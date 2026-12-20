// Run with node --test tests/screen-share.test.cjs. The browser client is a
// single closure. Replace its startup in memory so tests can use its real
// capture, sender and stats code without a DOM or a physical display.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const app = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
function client() {
  const boot = app.lastIndexOf('\nwire();');
  assert.ok(boot > 0);
  const api = 'S, V, prefs, screenConstraints, screenNeedsRestart, screenQ, camQ, tuneNow, statsTick, rtcConfig';
  return vm.runInNewContext(app.slice(0, boot) + '\nreturn {' + api + '};\n})();', {
    window: {}, location: { host: '127.0.0.1:7777' }, setInterval() {},
  });
}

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
    assert.ok(screenQ().br > 40e6);
  }
  assert.equal(prefs.screenFps, 15);
  assert.equal(camQ().br, 2.5e6);
});

test('Source budgets scale with capture and stay bounded on very large screens', () => {
  const { prefs, V, screenQ } = client();
  prefs.screenRes = 'source';
  V.screen = display(1920, 1080, 60);
  const hd = screenQ().br;
  assert.ok(hd > 6.4e6);
  V.screen = display(3840, 2160, 60);
  assert.equal(screenQ().br, 4 * hd);
  V.screen = display(7680, 4320, 240);
  assert.equal(screenQ().br, 200e6);
});

test('a reused sender loses its preset limit even on fallback and restores it on switching back', async () => {
  const { prefs, V, tuneNow } = client();
  V.screen = display(1920, 1080, 60);
  const encodings = [{}, {}, { maxFramerate: 15, maxBitrate: 1200000, scaleResolutionDownBy: 2 }, {}];
  const trs = encodings.map((_, i) => ({ sender: {
    getParameters: () => ({ encodings: [{ ...encodings[i] }] }),
    async setParameters(p) {
      if (p.degradationPreference) throw new Error('Preference unavailable');
      encodings[i] = p.encodings[0];
    },
  } }));
  const p = { pc: { currentRemoteDescription: {}, getTransceivers: () => trs } };
  prefs.screenFps = 15;
  prefs.screenRes = 'source';
  await tuneNow(p);
  assert.equal('maxFramerate' in encodings[2], false);
  assert.equal(encodings[2].scaleResolutionDownBy, 1);
  assert.ok(encodings[2].maxBitrate > 6.4e6);
  assert.equal(encodings[1].maxFramerate, 30);
  assert.equal(encodings[3].maxBitrate, 128000);
  prefs.screenRes = '720';
  await tuneNow(p);
  assert.equal(encodings[2].maxFramerate, 15);
  assert.equal(encodings[2].maxBitrate, 1200000);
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

test('a temporary size after switching presets does not pin the bitrate of the restored screen', async () => {
  const { V, prefs, screenQ, tuneNow, statsTick } = client();
  V.channel = 7;
  V.screenCap = { source: true };
  prefs.screenRes = 'source';
  V.screen = display(800, 600, 60);
  const trs = [0, 1, 2, 3].map(() => ({ sender: {
    getParameters: () => ({ encodings: [{}] }),
    async setParameters(p) { this.bitrate = p.encodings[0].maxBitrate; },
  } }));
  const peer = { pc: { currentRemoteDescription: {}, getTransceivers: () => trs, getStats: async () => new Map() } };
  V.peers.set(2, peer);
  await tuneNow(peer);
  const first = trs[2].sender.bitrate;
  V.screen.getSettings = () => ({ width: 1920, height: 1080, frameRate: 60 });
  await statsTick();
  await peer.tuning;
  assert.ok(trs[2].sender.bitrate > first);
  assert.equal(trs[2].sender.bitrate, screenQ().br);
  const last = peer.tuning;
  await statsTick();
  assert.equal(peer.tuning, last, 'an unchanged capture should not reconfigure the sender');
});

test('screen labels show measured local and decoded FPS even with detailed stats off', async () => {
  const { V, S, prefs, statsTick } = client();
  S.me = 1;
  V.stage = true;
  V.channel = 7;
  V.screen = display(2560, 1440, 480);
  V.screenCap = { source: true };
  prefs.screenRes = 'source';
  const samples = new Map([
    ['src', { type: 'media-source', trackIdentifier: V.screen.id, framesPerSecond: 58 }],
    ['out', { type: 'outbound-rtp', mid: '2', mediaSourceId: 'src', framesPerSecond: 56 }],
    ['in', { type: 'inbound-rtp', mid: '2', frameWidth: 1280, frameHeight: 720, framesPerSecond: 24 }],
  ]);
  V.peers.set(2, { pc: { getTransceivers: () => [{}, {}, { mid: '2' }], getStats: async () => samples } });
  for (const key of ['s1', 's2']) V.tiles.set(key, { video: { hidden: false }, quality: {} });
  await statsTick();
  assert.equal(V.tiles.get('s1').quality.textContent, 'Capture 2560×1440 · 58 fps');
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 24 fps');
  samples.get('in').framesPerSecond = 0;
  await statsTick();
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 0 fps');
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
