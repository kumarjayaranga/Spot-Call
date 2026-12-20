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
  const api = 'S, V, prefs, screenConstraints, screenNeedsRestart, screenQ, camQ, statsTick, rtcConfig, hub';
  return vm.runInNewContext(app.slice(0, boot) + '\nreturn {' + api + '};\n})();', { matchMedia: () => ({ matches: false }), navigator: {},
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
  hub.stats = {
    sending: { 2: { w: 2560, h: 1440, fps: 59.9, want: 60 } },
    showing: { '2|screen': { w: 1280, h: 720, fps: 30.1, want: 30, delay: 240 } },
  };
  for (const key of ['s1', 's2']) V.tiles.set(key, { video: { hidden: false }, quality: {} });
  await statsTick();
  assert.equal(V.tiles.get('s1').quality.textContent, 'Sending 2560×1440 · 60 fps');
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 30 fps');
  hub.stats.showing['2|screen'].delay = 3210;
  await statsTick();
  assert.equal(V.tiles.get('s2').quality.textContent, '1280×720 · 30 fps · 3.2 s behind');
});
