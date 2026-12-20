// Run with node --test tests/screen-share.test.cjs. The browser client is a
// single closure. Replace its startup in memory so tests can use its real
// capture, sender and stats code without a DOM or a physical display.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
function client(extra = {}) {
  const boot = app.lastIndexOf('\nwire();');
  assert.ok(boot > 0);
  const api = 'S, V, prefs, screenConstraints, screenNeedsRestart, screenQ, camQ, statsTick, statsLoop, rtcConfig, hub, relayVoice, hubClose, ' +
    'setWatching, isWatching, hubTidy, hubMessage, hubView, callVolume, setCallVolume, audioCtx, setHeard, ' +
    'ST, diagnosticSections, diagnosticReport, resetPlayback, samplePlayback';
  const document = {
    createElement: () => ({ nodeType: 1, textContent: '', append(el) { this.textContent += el.textContent; } }),
    createTextNode: (textContent) => ({ nodeType: 3, textContent }),
  };
  return vm.runInNewContext(app.slice(0, boot) + '\nreturn {' + api + '};\n})();', { matchMedia: () => ({ matches: false }), navigator: {},
    window: { AudioEncoder: true, AudioDecoder: true }, location: { host: '127.0.0.1:7777' }, setInterval() { return 1; },
    document, Worker: class { postMessage() {} }, clearTimeout, ...extra,
  });
}

test('sharing is opt-in per person and stream, independent of voice and limited to this share', () => {
  const { V, S, hub, isWatching, setWatching, hubTidy, hubMessage, hubView, hubClose } = client({
    window: { Worker: true, VideoEncoder: true, VideoDecoder: true },
  });
  S.me = 1; V.channel = 7;
  const remote = { user: 2, channel: 7, video: true, screen: true };
  S.voice = [{ user: 1, channel: 7, screen: true }, remote, { user: 3, channel: 8, video: true }];
  const sent = [];
  hub.w = { postMessage(m) { sent.push(JSON.parse(JSON.stringify(m))); } };
  hubView();
  assert.deepEqual(sent.at(-1).watch, { cam: [], screen: [] });
  setWatching(3, 'cam', true); setWatching(1, 'screen', true);
  assert.equal(sent.length, 1);
  setWatching(2, 'screen', true);
  assert.deepEqual(sent.at(-1).watch, { cam: [], screen: [2] });
  setWatching(2, 'cam', true);
  assert.deepEqual(sent.at(-1).watch, { cam: [2], screen: [2] });
  let stopped = 0, disconnected = 0;
  hub.shows.set('2|screen', { stream: { getTracks: () => [{ stop: () => stopped++ }] } });
  hub.ears.set(2, { gain: { disconnect: () => disconnected++ } });
  V.peers.set(2, { audio: {} });
  V.focus = 's2';
  setWatching(2, 'screen', false);
  assert.equal(V.focus, null);
  assert.equal(stopped, 1);
  assert.equal(disconnected, 1);
  assert.ok(V.peers.get(2).audio);
  assert.equal(isWatching(2, 'cam'), true);
  assert.deepEqual(sent.at(-1).watch, { cam: [2], screen: [] });
  // Late messages cannot recreate the picture or shared sound.
  V.bus = {}; V.ctx = { state: 'running' };
  hubMessage({ t: 'show', uid: 2, kind: 2 });
  hubMessage({ t: 'sound', uid: 2 });
  assert.equal(hub.shows.size + hub.ears.size, 0);
  remote.video = false; hubTidy();
  remote.video = true; hubTidy();
  assert.equal(isWatching(2, 'cam'), false);
  assert.deepEqual(sent.at(-1).watch, { cam: [], screen: [] });
  setWatching(2, 'screen', true);
  hubClose();
  assert.equal(isWatching(2, 'screen'), false);
});

test('playback gain sits before the limiter, leaves microphone and individual mute alone, and persists', () => {
  const storage = new Map();
  const localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) };
  const chain = [];
  function node(kind) { return { kind, connect(next) { chain.push([kind, next.kind]); return next; } }; }
  class AudioContext {
    state = 'running';
    destination = node('speaker');
    createGain() {
      return { ...node('gain'), gain: { value: 1, setTargetAtTime(x) { this.value = x; }, setValueAtTime(x) { this.value = x; } } };
    }
    createDynamicsCompressor() { return { ...node('limiter'), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} }; }
  }
  const overrides = { window: { AudioContext }, localStorage };
  const { V, hub, callVolume, setCallVolume, audioCtx, setHeard } = client(overrides);
  assert.equal(callVolume(), 100);
  V.sent = { enabled: true };
  const ctx = audioCtx();
  assert.deepEqual(chain, [['gain', 'limiter'], ['limiter', 'gain'], ['gain', 'speaker']]);
  const voice = { key: 'audio', gain: ctx.createGain() }, screen = { key: 'sound', gain: ctx.createGain() };
  V.peers.set(2, { audio: voice });
  const fallback = { key: 'audio', el: {} };
  V.peers.set(3, { audio: fallback });
  setHeard(2, { mute: true, svol: 150 });
  hub.ears.set(2, screen);
  setCallVolume(180);
  assert.equal(V.bus.gain.value, 1.8);
  assert.equal(voice.gain.gain.value, 0);
  assert.equal(screen.gain.gain.value, 1.5);
  assert.equal(fallback.el.volume, 1);
  assert.equal(client(overrides).callVolume(), 180);
  setCallVolume(40);
  assert.equal(fallback.el.volume, 0.4);
  setCallVolume(0);
  assert.equal(V.bus.gain.value, 0);
  assert.equal(fallback.el.muted, true);
  assert.equal(V.sent.enabled, true);
  setCallVolume(999);
  assert.equal(callVolume(), 300);
  setCallVolume(NaN);
  assert.equal(callVolume(), 100);
});

function display(width, height, fps) {
  return {
    id: 'screen-track', readyState: 'live',
    getSettings: () => ({ width, height, frameRate: fps }),
    getCapabilities: () => ({ frameRate: { max: fps } }),
  };
}

test('Source requests native pixels and the selected surface rate, independent of saved FPS', () => {
  const { prefs, V, screenConstraints, screenQ, camQ } = client();
  prefs.screenFps = 15;
  prefs.screenRes = 'source';
  const initial = screenConstraints();
  assert.equal(initial.resizeMode.ideal, 'none');
  assert.ok(initial.frameRate.ideal > 120);
  assert.equal(initial.frameRate.max, undefined);
  assert.equal(initial.width, undefined);
  assert.equal(initial.height, undefined);
  for (const fps of [59.94, 144, 165]) {
    V.screen = display(3440, 1440, fps);
    assert.equal(screenConstraints(V.screen).frameRate.ideal, fps);
    assert.equal(screenQ().fps, null);
  }
  assert.equal(prefs.screenFps, 15);
  assert.equal(camQ().fps, 30);
});

test('selecting Source on a capped share prompts for a new capture', () => {
  const { prefs, V, screenConstraints, screenNeedsRestart } = client();
  V.screen = display(1920, 1080, 30);
  V.screenCap = { w: 1920, h: 1080, fps: 30, source: false };
  assert.equal(screenConstraints().width.max, 1920);
  assert.equal(screenConstraints().frameRate.max, 30);
  assert.equal(screenNeedsRestart(), false);
  prefs.screenRes = 'source';
  assert.equal(screenNeedsRestart(), true);
  V.screenCap = { source: true };
  assert.equal(screenNeedsRestart(), false);
});

test('Hide my IP uses only the relay, and never falls back without one', () => {
  const { S, prefs, rtcConfig } = client();
  S.ice = ['stun:stun.example:3478'];
  S.turn = { urls: 'turn:127.0.0.1:1?transport=tcp', username: 'u', credential: 'c' };
  assert.equal(rtcConfig().iceTransportPolicy, undefined);
  assert.equal(rtcConfig().iceServers.length, 2);
  prefs.hideIp = true;
  assert.equal(rtcConfig().iceTransportPolicy, 'relay');
  assert.deepEqual([...rtcConfig().iceServers].map((s) => s.urls), [S.turn.urls]);
  S.turn = null;
  assert.equal(rtcConfig().iceTransportPolicy, 'relay');
  assert.equal(rtcConfig().iceServers.length, 0);
});

test('screen labels show what is really sent and shown, with the delay once it is long', async () => {
  const { V, S, hub, statsTick } = client();
  S.me = 1; V.stage = true; V.channel = 7;
  S.voice = [{ user: 2, channel: 7, screen: true }];
  V.watching.screen.add(2);
  hub.stats = {
    sending: { 2: { w: 2560, h: 1440, fps: 59.9, want: 60 } },
    showing: { '2|screen': { w: 1280, h: 720, fps: 30.1, want: 30, delay: 240 } },
  };
  for (const key of ['s1', 's2']) V.tiles.set(key, { video: { hidden: false }, quality: {} });
  await statsTick();
  assert.equal(V.tiles.get('s1').quality.textContent, 'Sending 2560×1440 · 60 fps');
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 30 fps delivered');
  hub.stats.showing['2|screen'].delay = 3210;
  await statsTick();
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 30 fps delivered · 3.2 s behind');
});

function tile(screen = false) {
  return { video: { hidden: !screen }, quality: screen && {}, stats: {
    replaceChildren(...lines) { this.lines = lines.map((l) => l.textContent); },
  } };
}

test('only one screen quality readout is visible when toggling detailed stats', async () => {
  const { V, S, hub, statsTick, statsLoop, prefs } = client();
  S.me = 1; V.stage = true; V.channel = 7;
  S.voice = [{ user: 2, channel: 7, screen: true }];
  V.watching.screen.add(2);
  hub.stats = { showing: { '2|screen': { w: 1728, h: 1080, fps: 60, bps: 66000, delay: 351 } } };
  const t = tile(true);
  V.tiles.set('s2', t);
  statsLoop();
  assert.equal(t.quality.hidden, false);
  prefs.stats = true;
  statsLoop();
  await statsTick();
  assert.equal(t.quality.hidden, true);
  assert.equal(t.stats.hidden, false);
  assert.deepEqual(t.stats.lines, ['1728×1080 · 60 fps delivered', '66 kbps · 351 ms delay']);
  prefs.stats = false;
  statsLoop();
  assert.equal(t.stats.hidden, true);
  assert.equal(t.quality.hidden, false);
  assert.equal(t.quality.textContent, '1728×1080 · 60 fps delivered');
});

test('an unwatched screen needs no stats loop and video updates do not resample WebRTC', async () => {
  let tick, reads = 0;
  const { V, S, statsLoop, prefs, hubMessage } = client({
    setInterval(fn) { if (fn.name === 'statsTick') tick = fn; return 1; },
    window: { Worker: true, VideoEncoder: true, VideoDecoder: true },
  });
  S.me = 1; V.stage = true; V.channel = 7;
  S.voice = [{ user: 2, channel: 7, screen: true }];
  V.peers.set(2, { pc: { getStats() { reads++; return new Map(); } } });
  statsLoop();
  assert.equal(tick, undefined);
  prefs.stats = true;
  statsLoop();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 1);
  hubMessage({ t: 'stats', sending: {}, showing: {} });
  assert.equal(reads, 1);
  await tick();
  assert.equal(reads, 2);
});

test('voice switches from WebRTC to relay measurements, including mixed calls and teardown', async () => {
  const { V, S, hub, statsTick, prefs, relayVoice, hubClose } = client();
  S.me = 1; S.media = 'test'; V.channel = 7; V.stage = true; prefs.stats = true;
  for (const id of [1, 2, 3, 4]) V.tiles.set('u' + id, tile());
  const lines = (uid) => V.tiles.get('u' + uid).stats.lines;
  let closedReads = 0;
  for (const id of [2, 3]) {
    V.peers.set(id, { pc: { close() {}, getStats() { closedReads++; } } });
    relayVoice(id, false);
  }
  let timestamp = 0;
  V.peers.set(4, { pc: { getStats() {
    timestamp += 1000;
    return new Map([
      ['in', { type: 'inbound-rtp', timestamp, bytesReceived: timestamp * 4, packetsReceived: timestamp / 20, packetsLost: 0, jitter: 0.005 }],
      ['out', { type: 'outbound-rtp', timestamp, bytesSent: timestamp * 3 }],
      ['pair', { type: 'candidate-pair', nominated: true, state: 'succeeded', currentRoundTripTime: 0.064, localCandidateId: 'ice', remoteCandidateId: 'other' }],
      ['other', { candidateType: 'host' }],
      ['ice', { candidateType: timestamp === 2000 ? 'relay' : 'host' }],
    ]);
  } } });
  await statsTick();
  assert.deepEqual(lines(2), ['voice relay · waiting for audio']);
  assert.doesNotMatch(lines(1).join(' '), /0 kbps/);
  const worker = hub.v;
  const data = { t: 'voiceStats', sending: 64000, rtt: 45, receiving: { 2: { bps: 48000, jitter: 7, gaps: 2 } } };
  worker.onmessage({ data });
  await statsTick();
  assert.deepEqual(lines(1), ['voice 24 kbps · 64 ms', 'relay', 'relay out · 64 kbps', 'host RTT 45 ms']);
  assert.deepEqual(lines(2), ['voice relay · 48 kbps', 'host RTT 45 ms', 'gaps 2 · jitter 7 ms']);
  assert.deepEqual(lines(3), ['voice relay · waiting for audio', 'host RTT 45 ms']);
  assert.deepEqual(lines(4), ['voice 32 kbps · 64 ms', 'loss 0.0% · jitter 5 ms · relay']);
  assert.equal(closedReads, 0);
  hub.voiceStats.time -= 4000;
  await statsTick();
  assert.deepEqual(lines(2), ['voice relay · waiting for audio']);
  assert.match(lines(4)[1], /direct/);
  hubClose();
  worker.onmessage({ data });
  assert.equal(hub.voiceStats, null);
});

test('displayed FPS uses browser presentation deltas, even with skipped callbacks and repeat encodes', async () => {
  let now = 0, next, canceled;
  const { S, V, ST, hub, statsTick, prefs, resetPlayback } = client({ performance: { now: () => now } });
  const t = tile(true);
  Object.assign(t.video, { srcObject: {}, clientWidth: 800, requestVideoFrameCallback(fn) { next = fn; return 8; },
    cancelVideoFrameCallback(id) { canceled = id; } });
  S.me = 1; V.stage = true; V.channel = 7; V.watching.screen.add(2); V.tiles.set('s2', t);
  hub.stats = { sending: {}, showing: { '2|screen': { w: 1280, h: 720, fps: 60, encoded: 60, captured: 8, delay: 220, bps: 32000 } } };
  let report;
  ST.inspect = (sections) => { report = sections; };
  await statsTick();
  assert.equal(t.quality.textContent, '1280×720');
  next(0, { presentedFrames: 79 });
  now = 1500; next(now, { presentedFrames: 115 });
  await statsTick();
  assert.equal(t.quality.textContent, '1280×720 · 24 fps');
  const rows = Object.fromEntries(report[1].rows);
  assert.deepEqual([rows.Captured, rows.Encoded, rows.Delivered, rows.Displayed], ['8.0 fps', '60.0 fps', '60.0 fps', '24.0 fps']);
  prefs.stats = true;
  now = 2500; await statsTick();
  assert.match(t.stats.lines[0], /0 fps displayed/);
  resetPlayback(t);
  assert.equal(canceled, 8);
  const before = next;
  before(3100, { presentedFrames: 199 });
  assert.equal(next, before);
  assert.equal(t.playback, null);
});

test('playback quality fallback subtracts dropped frames, recovers only a visible frozen player', () => {
  let now = 100, total = 8;
  const sent = [], document = { hidden: false };
  const { hub, samplePlayback } = client({ performance: { now: () => now }, document });
  const t = { video: { srcObject: {}, clientWidth: 700, getVideoPlaybackQuality: () => ({ totalVideoFrames: total, droppedVideoFrames: total / 4 }) } };
  hub.link = 'connected'; hub.w = { postMessage: (m) => sent.push(m.k) };
  const read = () => samplePlayback(t, '8|cam', 60);
  assert.equal(read(), null);
  total += 60; now += 1000;
  assert.equal(read(), 45);
  now += 4000; assert.equal(read(), 0);
  assert.deepEqual(sent, []);
  now += 1000; read(); read();
  assert.deepEqual(sent, ['8|cam']);
  document.hidden = true; now += 9000; read();
  assert.equal(sent.length, 1);
});

test('diagnostics work without tile stats, separate relay gaps from loss and omit identifying data', async () => {
  const { S, V, ST, hub, statsTick, diagnosticReport } = client();
  S.me = 100; S.token = 'PRIVATE'; S.users.set(200, { name: 'HiddenName' });
  V.stage = true; V.channel = 3;
  V.peers.set(200, { relay: true });
  hub.voiceLink = 'connected';
  hub.voiceStats = { time: Date.now(), receiving: { 200: { gaps: 2, bps: 16000 } }, rtt: 83 };
  let full = false;
  V.peers.set(300, { pc: { connectionState: 'connected', getStats: () => new Map([
    ['pair', { type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'l', remoteCandidateId: 'r' }],
    ['l', { candidateType: 'host', address: '127.0.0.1' }], ['r', full ? { candidateType: 'relay' } : {}],
  ]) } });
  let text;
  ST.inspect = (sections) => { text = diagnosticReport(sections); };
  await statsTick();
  assert.match(text, /Voice relay RTT 83 ms/);
  assert.match(text, /Voice · host relay · Peer 1[\s\S]*Audio gaps 2/);
  assert.match(text, /Voice · WebRTC · Peer 2/);
  assert.doesNotMatch(text, /direct|PRIVATE|HiddenName|127\.0\.0\.1|NaN|undefined|200|300/);
  full = true;
  await statsTick();
  assert.match(text, /TURN relay/);
});
