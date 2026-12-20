// Exercise the real socket handlers, microphone lifetime and join/leave
// state machine with deterministic timers, without opening a real device.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
const boot = source.lastIndexOf('\nwire();');
const settle = () => new Promise((resolve) => setImmediate(resolve));

function room() {
  const timers = new Map(), sockets = [], tracks = [], notices = [];
  const timer = (fn, ms) => { timers.set(fn, ms); return fn; };
  const clear = (fn) => timers.delete(fn);
  const run = (ms) => {
    const fn = [...timers.keys()].find((f) => timers.get(f) === ms);
    assert.ok(fn, 'expected timer for ' + ms);
    fn();
  };
  const element = () => ({ nodeType: 1, replaceChildren() {}, append() {}, addEventListener() {}, setAttribute() {} });
  const elements = new Map();
  const document = { querySelector(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement: element, createTextNode: element };
  class Socket {
    constructor() { sockets.push(this); this.readyState = 1; this.sent = []; }
    close() { this.readyState = 3; this.onclose(); }
    send(value) { this.sent.push(JSON.parse(value)); }
    receive(m) { this.onmessage({ data: JSON.stringify(m) }); }
  }
  const mic = () => {
    const t = { enabled: true, getConstraints: () => ({}), applyConstraints: async () => {}, stop() { this.stopped = true; } };
    tracks.push(t);
    return { getTracks: () => [t], getAudioTracks: () => [t] };
  };
  const mediaDevices = { getUserMedia: mic };
  const mocks = [
    'renderServer = renderMe = renderMembers = renderVoiceDock = renderStage = renderChannels = openChannel = () => {};',
    'showAuth = selfMeter = beep = camMark = applyHearing = () => {};',
    'showStage = setStage = (on) => { V.stage = on; hubView(); };',
    'hubOpen = () => { hubClose(); hub.w = { postMessage(m) { hub.last = m; } }; };',
    'toast = (s) => notices.push(s);',
    'return {S, V, ON, hub, connect, voiceJoin, voiceLeave, cancelResume, signOut, peer}; })();',
  ];
  const api = vm.runInNewContext(source.slice(0, boot) + mocks.join('\n'), {
    document, notices, window: { isSecureContext: true, RTCPeerConnection: true, AudioEncoder: true, AudioDecoder: true }, navigator: { mediaDevices },
    RTCPeerConnection: class { close() {} }, WebSocket: Socket, location: { host: 'localhost', hash: '' },
    setInterval: timer, setTimeout: timer, clearInterval: clear, clearTimeout: clear, matchMedia: () => ({ matches: false }),
  });
  const ready = { t: 'ready', me: 1, users: [], server: {}, online: [], last: {},
    channels: [{ id: 7, kind: 'voice', name: 'Lounge' }], voice: [
      { user: 2, channel: 7, video: true, cam_id: 'camera', screen: true, screen_id: 'screen' },
    ] };
  const joined = { t: 'voice_joined', channel: 7, peers: [], call_id: '1234567890abcdef', smuted: false };
  const { S, V } = api;
  S.token = 'test'; api.connect();
  const first = S.ws;
  first.onopen(); first.receive(ready);
  V.channel = 7; V.stage = true; V.stream = mic(); V.callId = joined.call_id;
  V.watching.screen.add(2); V.watching.cam.add(2);
  const reconnect = (override = {}) => {
    run(1000);
    const ws = S.ws;
    ws.onopen(); ws.receive({ ...ready, ...override });
    return ws;
  };
  return { ...api, run, first, tracks, joined, reconnect, mediaDevices, mic, sockets, ready, notices };
}

test('reconnect after authentication preserves voice choices and only uninterrupted opt-in shares', async () => {
  const { first, tracks, reconnect, joined, V, hub, ready, notices } = room();
  V.screen = { stop() { this.stopped = true; } }; V.cam = { stop() { this.stopped = true; } };
  const { screen, cam } = V;
  V.muted = V.deaf = true;
  first.close();
  assert.ok(screen.stopped && cam.stopped && tracks[0].stopped);
  assert.equal(V.channel, null);
  const ws = reconnect({ voice: [{ ...ready.voice[0], cam_id: 'new' }] });
  first.receive({ t: 'voice_kicked' }); // stale socket
  await settle();
  assert.deepEqual(ws.sent, [
    { t: 'auth', token: 'test' }, { t: 'voice_join', channel: 7, resume: joined.call_id, muted: true, deaf: true },
  ]);
  assert.equal(tracks[1].enabled, false);
  ws.receive(joined);
  assert.equal(V.channel, 7); assert.equal(V.reconnects, 1);
  assert.equal(V.stage, true); assert.equal(tracks[1].enabled, false);
  assert.equal(V.cam, null); assert.equal(V.screen, null);
  assert.deepEqual([...V.watching.screen], [2]); assert.equal(V.watching.cam.size, 0);
  assert.equal(hub.last.watch.screen[0], 2);
  assert.match(notices.at(-1), /reconnected/);
});

test('silent signaling reconnects once, retains chat view and applies server mute before publishing', async () => {
  const { first, run, V, reconnect, tracks, joined, sockets } = room();
  V.stage = false;
  for (let i = 0; i < 4; i++) run(5000);
  assert.equal(first.readyState, 3);
  const ws = reconnect();
  await settle();
  ws.receive({ ...joined, smuted: true });
  assert.equal(sockets.length, 2);
  assert.equal(V.stage, false);
  assert.equal(V.channel, 7);
  assert.equal(tracks[1].enabled, false);
});

test('a second drop during a retry keeps the original deadline and cancels pending microphone access', async () => {
  const { first, reconnect, run, V, tracks, mic, mediaDevices } = room();
  let finish;
  mediaDevices.getUserMedia = () => new Promise((resolve) => { finish = resolve; });
  first.close();
  const deadline = V.resume.until;
  reconnect().close();
  assert.equal(V.resume.until, deadline);
  run(45000); finish(mic()); await settle();
  assert.equal(tracks[1].stopped, true);
  assert.equal(V.resume, null);
  assert.equal(reconnect().sent.length, 1);
});

test('cancel, sign-out, leave, kick, move and missing channels cannot unexpectedly open a microphone', async () => {
  for (const action of ['cancel', 'leave', 'voice_moved', 'voice_kicked', 'deleted', 'account', 'auth_failed']) {
    const { first, cancelResume, reconnect, V, S, tracks, voiceLeave, run } = room();
    if (action === 'leave') voiceLeave();
    if (action.startsWith('voice_')) first.receive({ t: action });
    first.close();
    if (action === 'cancel') cancelResume();
    if (action === 'auth_failed') {
      // The server rejects the sign-in before sending a fresh snapshot.
      run(1000); S.ws.receive({ t: 'auth_failed' });
      assert.equal(S.token, null); assert.equal(V.resume, null); assert.equal(tracks.length, 1);
      continue;
    }
    const ws = reconnect(action === 'deleted' ? { channels: [] } : action === 'account' ? { me: 3 } : {});
    await settle();
    assert.equal(ws.sent.some((m) => m.t === 'voice_join'), false, action);
    assert.equal(tracks.length, 1, action);
    assert.equal(V.resume, null, action);
  }
});

test('cancel after a join request closes capture and rejects the late confirmation', async () => {
  const { first, reconnect, V, joined, tracks, cancelResume } = room();
  first.close(); const ws = reconnect(); await settle();
  cancelResume(); ws.receive(joined);
  assert.equal(V.channel, null);
  assert.ok(tracks[1].stopped);
  assert.equal(ws.sent.at(-1).t, 'voice_leave');
});

test('denied microphone access ends automatic rejoin without a repeated permission request', async () => {
  const { first, reconnect, mediaDevices, V, notices } = room();
  let attempts = 0;
  mediaDevices.getUserMedia = async () => { attempts++; throw Error('Permission denied'); };
  first.close();
  const ws = reconnect(); await settle();
  assert.match(notices.at(-1), /Microphone not available/);
  assert.equal(V.resume, null);
  ws.close(); reconnect(); await settle();
  assert.equal(attempts, 1);
});

test('a previously connected voice peer can recover briefly before switching to the relay', () => {
  const { peer, V, run, first } = room();
  const p = peer(2, false);
  const state = (s) => { p.pc.connectionState = s; p.pc.onconnectionstatechange(); };
  state('connected'); state('disconnected'); state('connected');
  assert.equal(p.relay, false);
  state('disconnected');
  run(6000);
  assert.equal(p.relay, true);
  assert.equal(first.sent.at(-1).data.relay, true);
  V.peers.delete(2);
  p.pc.onicecandidate({ candidate: {} });
  assert.equal(first.sent.at(-1).data.relay, true);
});
