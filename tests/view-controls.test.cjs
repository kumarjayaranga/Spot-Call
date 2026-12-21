// Exercise the shipped call controls without opening a device or a network
// connection. As in recovery.test.cjs, only substitute startup in memory.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../web/app.js'), 'utf8');
const boot = source.lastIndexOf('\nwire();');
const plain = (x) => JSON.parse(JSON.stringify(x));

function element(tag = 'div') {
  return {
    tag, nodeType: 1, children: [], style: { setProperty() {} }, classList: { add() {}, remove() {} },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    addEventListener(k, fn) { this[k] = fn; }, removeEventListener(k) { delete this[k]; },
    setAttribute(k, v) { this[k] = v; }, remove() { this.removed = true; }, play: async () => {},
    showModal() {}, close() {}, focus() {},
    querySelectorAll(name) { return this.children.flatMap((c) => c.tag === name ? [c] : c.querySelectorAll(name)); },
  };
}

function room() {
  assert.ok(boot > 0);
  const notices = [], sent = [], layer = element();
  const document = { body: element(), hidden: false, createElement: element, createElementNS: (_, tag) => element(tag),
    createTextNode: (textContent) => ({ ...element('#text'), textContent }),
    querySelector: (id) => id === '#layer' ? layer : element() };
  const worker = { postMessage(m) { sent.push(plain(m)); } };
  const env = {
    document, notices, worker, navigator: {}, location: { host: 'localhost' },
    window: { Worker: true, VideoEncoder: true, VideoDecoder: true, addEventListener() {}, removeEventListener() {} },
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
    setTimeout() {}, setInterval() {}, clearTimeout,
  };
  const api = vm.runInNewContext(source.slice(0, boot) + [
    'toast = (s) => notices.push(s);',
    'renderStage = renderMe = selfMeter = renderVoiceDock = beep = statsLoop = () => {};',
    'hubOpen = () => { hubClose(); hub.w = worker; };',
    'openChannel = () => setStage(false); showStage = setStage;',
    'return { S, V, hub, ON, setWatching, setViewQuality, hubView, hubTidy, hubMessage, hubClose, viewers, rememberCall,',
    '  callKey, startPip, closePip, bindPip, openPlayback, heardOf, diagnosticSections }; })();',
  ].join('\n'), env);
  const { S, V, hub } = api;
  S.me = 1; V.stage = true; V.channel = 7; hub.w = worker;
  S.voice = [{ user: 1, channel: 7 }, { user: 2, channel: 7, screen: true, video: true, cam_id: 'cam', screen_id: 'screen' },
    { user: 3, channel: 7, screen: true }, { user: 4, channel: 9 }];
  for (const { user } of S.voice) S.users.set(user, { id: user, name: 'Person ' + user });
  const screen = { uid: 2, k: 's2', what: 'screen', streamKey: '2|screen', pipBtn: element(), video: element(), el: element() };
  const watch = () => {
    api.setWatching(2, 'screen', true);
    screen.video.srcObject = { getTracks: () => [] };
    hub.shows.set(screen.streamKey, { stream: screen.video.srcObject });
  };
  return { ...api, screen, watch, document, layer, notices, sent, last: () => sent.at(-1) };
}

test('playback choices are per watched share and never replace its sound or opt in another person', () => {
  const { watch, V, hub, sent, last, setWatching, setViewQuality, hubMessage, notices } = room();
  setViewQuality(2, 'screen', 1);
  assert.equal(sent.length, 0);
  watch(); setWatching(2, 'cam', true);
  const ear = {};
  hub.ears.set(2, ear);
  setViewQuality(2, 'screen', 1); setViewQuality(2, 'cam', 2);
  setViewQuality(3, 'screen', 2); setViewQuality(2, 'screen', -1);
  assert.deepEqual(last().watch, { screen: [2], cam: [2] });
  assert.deepEqual(last().quality, { '2|screen': 1, '2|cam': 2 });
  hubMessage({ t: 'qualityerror', uid: 2, kind: 2, quality: 2 });
  assert.equal(notices.length, 0);
  hubMessage({ t: 'qualityerror', uid: 2, kind: 2, quality: 1 });
  assert.match(notices[0], /720p.*Original/);
  assert.deepEqual(last().quality, { '2|cam': 2 });
  assert.ok(V.watching.screen.has(2)); assert.equal(hub.ears.get(2), ear);
  setWatching(2, 'cam', false); setWatching(2, 'cam', true);
  assert.deepEqual(last().quality, {});
});

test('only uninterrupted shares keep their quality on voice rejoin and an id change clears the watch', () => {
  const { watch, V, S, ON, last, hubClose, rememberCall, setWatching, setViewQuality, hubTidy } = room();
  watch(); setWatching(2, 'cam', true);
  setViewQuality(2, 'screen', 2); setViewQuality(2, 'cam', 1);
  rememberCall(); hubClose();
  V.stream = { getAudioTracks: () => [] }; V.joining = 7;
  S.voice[1].cam_id = 'changed';
  ON.voice_joined({ channel: 7, peers: [] });
  assert.deepEqual(last().watch, { screen: [2], cam: [] });
  assert.deepEqual(last().quality, { '2|screen': 2 });
  const before = new Map([[2, { ...S.voice[1] }]]);
  S.voice[1].screen_id = 'new';
  hubTidy(before);
  assert.deepEqual(last().watch.screen, []); assert.equal(V.viewQuality.size, 0);
});

test('viewer presence is limited to subscribed peers in this channel and distinguishes empty from unknown', () => {
  const { viewers, hubMessage } = room();
  assert.equal(viewers('screen'), undefined);
  const active = { user: 2, paused: false, quality: 1 }, sound = { user: 3, paused: true, quality: 0 };
  hubMessage({ t: 'audience', cam: [], screen: [active, sound, { user: 1 }, { user: 4 }, { user: 9 }] });
  assert.deepEqual(plain(viewers('cam')), []);
  assert.deepEqual(plain(viewers('screen')), [active, sound]);
  hubMessage({ t: 'link', state: 'reconnecting' });
  assert.equal(viewers('screen'), undefined);
});

test('native PiP stays subscribed when hidden and releases its exception on system close or late completion', async () => {
  const { watch, screen, V, startPip, document, setWatching, hubView, last } = room();
  watch();
  document.pictureInPictureEnabled = true;
  let exited = 0;
  document.exitPictureInPicture = async () => { exited++; document.pictureInPictureElement = null; };
  screen.video.requestPictureInPicture = async () => { document.pictureInPictureElement = screen.video; };
  await startPip(screen);
  document.hidden = true; hubView();
  assert.equal(last().pip, screen.streamKey); assert.equal(last().visible, false);
  document.pictureInPictureElement = null; screen.video.leavepictureinpicture();
  assert.equal(last().pip, null); assert.equal(V.pip, null);
  let resolve;
  screen.video.requestPictureInPicture = () => new Promise((done) => { resolve = done; });
  const opening = startPip(screen);
  setWatching(2, 'screen', false);
  document.pictureInPictureElement = screen.video; resolve(); await opening;
  assert.equal(exited, 1); assert.equal(V.pip, null);
});

test('denied PiP falls back to a single muted draggable video in chat and can resume a rebound stream', async () => {
  const { watch, hub, screen, V, startPip, document, setWatching, hubView, bindPip, last } = room();
  watch(); setWatching(2, 'cam', true);
  document.pictureInPictureEnabled = true;
  screen.video.requestPictureInPicture = async () => { throw Error('unavailable'); };
  await startPip(screen);
  const p = V.pip;
  assert.equal(p.native, false); assert.ok(p.video.muted);
  assert.equal(p.video.srcObject, screen.video.srcObject);
  assert.equal(last().on, false); assert.equal(last().pip, '2|screen');
  document.hidden = true; hubView(); assert.equal(last().pip, null);
  document.hidden = false; hubView(); assert.equal(last().pip, '2|screen');
  const stream = { getTracks: () => [] };
  hub.shows.set('2|screen', { stream }); bindPip(p); assert.equal(p.video.srcObject, stream);
  p.el.querySelectorAll('button')[1].click();
  assert.equal(V.pip, null); assert.ok(p.el.removed);
  assert.deepEqual(last().watch, { cam: [2], screen: [] });
});

test('playback sliders and mute apply only to shared sound and stale fallback resets its own radio', () => {
  const { watch, screen, openPlayback, V, heardOf, last, hubMessage } = room();
  watch(); openPlayback(screen);
  const inputs = V.panel.body.querySelectorAll('input');
  const [, medium, , slider, mute] = inputs;
  medium.checked = true; medium.change();
  assert.equal(last().quality['2|screen'], 1);
  slider.value = 165; slider.oninput(); mute.checked = true; mute.change();
  assert.deepEqual(plain(heardOf(2)), { vol: 100, mute: false, svol: 165, smute: true });
  hubMessage({ t: 'qualityerror', uid: 2, kind: 2, quality: 1 });
  V.panel.refresh();
  assert.equal(inputs[0].checked, true); assert.match(V.panel.notice.textContent, /Switched to Original/);
});

test('call-only shortcuts protect text entry, repeats, menus and modifiers and preserve mute across deafen', () => {
  const { V, callKey, layer } = room();
  let handled = 0;
  const press = (key, extra = {}) => callKey({ key, shiftKey: true, target: {}, preventDefault: () => handled++, ...extra });
  for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'isComposing', 'repeat', 'defaultPrevented']) press('M', { [flag]: true });
  press('M', { shiftKey: false }); press('M', { target: { closest: () => ({}) } });
  layer.children.push(element()); press('M'); layer.children.pop();
  V.stage = false; press('M'); V.stage = true;
  assert.equal(handled, 0);
  press('M'); press('D'); assert.ok(V.deaf && V.muted);
  press('d'); assert.ok(!V.deaf && V.muted); assert.equal(handled, 3);
  press('?'); assert.ok(V.panel);
});

test('sender diagnostics distinguish an idle capture from the highest active upload and combined bitrate', () => {
  const { V, diagnosticSections } = room();
  V.screen = {};
  const rows = (s) => Object.fromEntries(diagnosticSections({ sending: { 2: s } }, new Map(), null)[1].rows);
  const sample = { fresh: 60, w: 1280, h: 720, bps: 1500000, quality: 1, fps: 30 };
  assert.deepEqual(rows({ ...sample, idle: true }), { Video: 'Waiting for viewers', Captured: '60.0 fps' });
  assert.equal(rows(sample).Resolution, '1280×720');
  assert.equal(rows(sample)['Highest quality'], '720p');
  assert.equal(rows(sample)['Total video upload'], '1.5 Mbps');
});
