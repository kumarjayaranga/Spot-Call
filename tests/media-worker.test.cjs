// Run with node --test tests/media-worker.test.cjs. Runs the real worker code
// with a clock and an encoder of our own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(require.resolve('../web/media-worker.js'), 'utf8');
function worker() {
  const env = { t: 0, encoded: [], sent: [], posts: [], held: [], encoders: 0 };
  class VideoFrame {
    constructor(src, init) { this.displayWidth = src.displayWidth; this.displayHeight = src.displayHeight; this.timestamp = init.timestamp ?? src.timestamp; this.rotation = ((src.rotation || 0) + (init.rotation || 0)) % 360;
      if (init.rotation % 180) { this.displayWidth = src.displayHeight; this.displayHeight = src.displayWidth; } }
    get rotation() { return this.r; }
    set rotation(r) { this.r = r; }
    close() {}
  }
  class VideoEncoder {
    static async isConfigSupported(config) { return { supported: true, config }; }
    constructor(cb) { env.encoders++; this.cb = cb; this.encodeQueueSize = 0; this.state = 'configured'; }
    configure(cfg) { this.cfg = cfg; }
    encode(f, o) {
      env.encoded.push({ rot: f.rotation, fw: f.displayWidth, at: f.timestamp / 1000, w: this.cfg.width, h: this.cfg.height, key: o.keyFrame, opts: o });
      const out = () => this.cb.output({ type: o.keyFrame ? 'key' : 'delta', timestamp: f.timestamp + (env.off || 0), byteLength: env.size || 10, copyTo() {} });
      if (env.hold) env.held.push(out); else out();
    }
    close() { this.state = 'closed'; }
  }
  const self = { postMessage: (m) => env.posts.push(m) };
  const api = vm.runInNewContext('(() => {' + code + '\nreturn { Cast, Show, shows, casts, out, ACK, lag, onAck, onClock, message: (data) => self.onmessage({ data }), setLate(ms) { late = ms; }, setSmall() { small = true; }, onBinary, connect() { open = false; connect(); }, setup() { offset = 0; open = true; ws = { send: (b) => env.sent.push(b) }; } }; })()', {
    self, env, VideoFrame, VideoEncoder, TextEncoder, TextDecoder, setInterval(fn, ms) { if (ms === 1000) env.stats = fn; if (ms === 2000) env.clock = fn; },
    setTimeout(fn, ms) { env.retry = { fn, ms }; }, performance: { now: () => env.t, timeOrigin: 0 },
    VideoDecoder: class { constructor(cb) { this.cb = cb; this.state = 'configured'; } configure() {} decode(c) { this.cb.output({ timestamp: c.timestamp, displayWidth: 1280, displayHeight: 720, close() {} }); } close() {} },
    WebSocket: class { constructor() { env.socket = this; this.readyState = 1; this.bufferedAmount = 0; } send(b) { env.sent.push(b); } close() { this.readyState = 3; this.onclose(); } },
    AudioEncoder: class { constructor({ output }) { env.audio = output; } },
    // Like the real one: counts on from the first piece's time.
    AudioDecoder: class { constructor(cb) { this.cb = cb; this.n = 0; } configure() {} close() {}
      decode(c) { this.first ??= c.timestamp; this.cb.output({ timestamp: this.first + this.n++ * 20000, numberOfFrames: 960, numberOfChannels: 1, sampleRate: 48000, copyTo() {}, close() {} }); } },
    EncodedAudioChunk: class { constructor(o) { Object.assign(this, o); } },
    EncodedVideoChunk: class { constructor(o) { Object.assign(this, o); } },
  });
  api.setup();
  return { env, ...api };
}
const pic = (w = 1920, h = 1080) => ({ displayWidth: w, displayHeight: h, close() {} });
const settle = () => new Promise((r) => setImmediate(r));

function voiceWorker() {
  const w = worker(), e = w.env;
  w.message({ t: 'open', voice: true });
  w.message({ t: 'to', users: [7, 8] });
  e.t = 42;
  e.socket.onmessage({ data: JSON.stringify({ t: 'clock', c: 0, s: 21 }) });
  function hear(uid, num, at, arrival, share = 1) {
    e.t = arrival;
    const data = new ArrayBuffer(24 + 5 + 160), d = new DataView(data);
    d.setUint8(0, 1); d.setUint8(1, 4); d.setUint32(4, uid, true);
    d.setUint32(8, num, true); d.setFloat64(12, at, true);
    d.setUint16(20, 5, true); d.setUint16(22, share, true);
    e.socket.onmessage({ data });
  }
  function sample(at) {
    e.t = at; e.stats();
    const m = e.posts.at(-1);
    assert.equal(m.t, 'voiceStats');
    return m;
  }
  return { w, e, hear, sample };
}

test('relay measures per-speaker Opus, host RTT, gaps and arrival jitter without changing playback', () => {
  const { e, hear, sample } = voiceWorker();
  hear(7, 100, 0, 100);
  hear(8, 0xffffffff, 0, 100);
  hear(8, 0, 20, 120);
  hear(7, 102, 40, 156);
  const first = sample(1000);
  assert.equal(e.posts.filter((m) => m.t === 'voice').length, 4);
  assert.deepEqual({ ...first.receiving[7] }, { bps: 2560, gaps: 1, jitter: 1 });
  assert.deepEqual({ ...first.receiving[8] }, { bps: 2560, gaps: 0, jitter: 0 });
  assert.equal(first.rtt, 42);
  assert.equal(first.sending, null);
  hear(7, 0, 1020, 1120, 2);
  const next = sample(3000);
  assert.deepEqual({ ...next.receiving[7] }, { bps: 640, gaps: null, jitter: null });
  assert.equal(next.receiving[8], undefined);
});

test('relay counts a single upload and excludes unsent audio and stale samples', () => {
  const { w, e, hear, sample } = voiceWorker();
  w.message({ t: 'sendsound', readable: { getReader: () => ({ read: () => new Promise(() => {}) }) } });
  const chunk = { timestamp: 10000, byteLength: 125, copyTo() {} };
  e.audio(chunk);
  e.socket.bufferedAmount = 16384;
  e.audio(chunk);
  assert.equal(sample(1000).sending, 1000);
  hear(8, 3, 1010, 1110);
  w.message({ t: 'to', users: [] });
  e.socket.bufferedAmount = 0;
  e.audio(chunk);
  const idle = sample(2000);
  assert.equal(idle.sending, null);
  assert.equal(idle.receiving[8], undefined);
  w.message({ t: 'to', users: [7] });
  hear(7, 4, 2010, 2110);
  e.socket.onclose();
  const closed = sample(3000);
  assert.equal(closed.rtt, null);
  assert.equal(closed.receiving[7], undefined);
});

// Runs a share: `when(t)` says whether a picture arrives in this millisecond.
async function share(w, cast, ms, when) {
  for (let i = 0; i < ms; i++) {
    w.env.t++;
    if (when(w.env.t)) cast.feed(pic());
    if (w.env.t % 4 === 0) cast.tick(w.env.t);
    if (w.env.t < 60) await settle();
  }
}

for (const [name, when] of [
  ['an even source', (t) => t % 16 === 0],
  ['a source that is faster', (t) => t % 7 === 0],
  ['a source that stops', (t) => t < 1000 && t % 16 === 0],
  ['an uneven source', (t) => t % 50 === 0 || t % 50 === 3 || t % 50 === 31],
]) {
  test('exactly the chosen rate and size from ' + name, async () => {
    const w = worker(), cast = new w.Cast(2, 60);
    await share(w, cast, 500, when);
    const a = w.env.encoded.length;
    await share(w, cast, 5000, when);
    const got = w.env.encoded.slice(a);
    assert.ok(Math.abs(got.length - 300) <= 2, got.length + ' pictures in 5 s');
    for (let i = 1; i < got.length; i++) assert.ok(Math.abs(got[i].at - got[i - 1].at - 1000 / 60) < 0.01, 'evenly spaced');
    assert.ok(got.every((f) => f.w === 1920 && f.h === 1080));
    assert.ok(got.every((f) => f.opts.avc.quantizer === got[0].opts.avc.quantizer), 'the sharpness never changes');
    assert.ok(got.filter((f) => f.key).length >= 2, 'full pictures to jump to');
  });
}

test('a slow upload keeps every picture, until it is 10 seconds behind', async () => {
  const w = worker(), cast = new w.Cast(2, 30);
  w.env.size = 30000; // 900 KB a second; nothing is ever acknowledged
  await share(w, cast, 9500, (t) => t % 33 === 0);
  const nums = [...w.env.sent, ...w.out.map((o) => o.buf)].map((b) => new DataView(b).getUint32(8, true));
  assert.deepEqual(nums, nums.map((_, i) => i), 'none missing');
  assert.equal(w.env.posts.filter((p) => p.t === 'sendskipped').length, 0);
  await share(w, cast, 3000, (t) => t % 33 === 0);
  assert.ok(w.env.posts.some((p) => p.t === 'sendskipped'));
  assert.ok(w.out[0].key, 'it goes on at a full picture');
  assert.ok(w.env.t - w.out[0].at < 5000);
});

test('late pictures are shown late, and all of them', async () => {
  const w = worker(), shown = [];
  w.message({ t: 'view', on: true, watch: { cam: [], screen: [9] } });
  const frame = (num, at, key) => {
    const info = key ? new TextEncoder().encode(JSON.stringify({ codec: 'avc1.640034', w: 1280, h: 720, fps: 50, lanes: 1 })) : new Uint8Array(0);
    const b = new ArrayBuffer(24 + info.length + 4), d = new DataView(b);
    d.setUint8(0, 1); d.setUint8(1, 2); d.setUint8(2, key ? 3 : 0); d.setUint32(4, 9, true); d.setUint32(8, num, true);
    d.setFloat64(12, at, true); d.setUint16(20, info.length, true); d.setUint16(22, 1, true);
    new Uint8Array(b, 24).set(info);
    return b;
  };
  let next = 0;
  for (w.env.t = 100; w.env.t < 12000; w.env.t++) {
    // The network stands still for 1.5 seconds, then delivers everything.
    const held = w.env.t > 5000 && w.env.t < 6500;
    while (!held && 100 + next * 20 + 40 <= w.env.t) { w.onBinary(frame(next, 100 + next * 20, next % 100 === 0)); next++; }
    const s = w.shows.get('9|screen');
    if (s) { s.show = (f) => shown.push(Math.round((f.timestamp / 1000 - 100) / 20)); if (w.env.t % 4 === 0) s.tick(w.env.t); }
  }
  assert.ok(shown.length > 450);
  assert.deepEqual(shown, shown.map((_, i) => i));
});

test('sound keeps its place after pieces were left out', () => {
  const w = worker(), info = new TextEncoder().encode(JSON.stringify({ codec: 'opus', rate: 48000, ch: 1 }));
  w.message({ t: 'view', on: true, watch: { cam: [], screen: [9] } });
  const piece = (num, at) => {
    const b = new ArrayBuffer(24 + info.length + 4), d = new DataView(b);
    d.setUint8(0, 1); d.setUint8(1, 3); d.setUint8(2, 1); d.setUint32(4, 9, true); d.setUint32(8, num, true);
    d.setFloat64(12, at, true); d.setUint16(20, info.length, true); d.setUint16(22, 1, true);
    new Uint8Array(b, 24).set(info);
    return b;
  };
  for (let i = 0; i < 200; i++) {
    const at = i * 20;
    w.env.t = at + 30;
    if (i < 50 || i >= 75) w.onBinary(piece(i, at)); // half a second is missing
    const s = w.shows.get('9|screen');
    if (s) s.tick(w.env.t);
  }
  const last = w.env.posts.filter((p) => p.t === 'sound').pop();
  assert.ok(last.at > 199 * 20, 'planned ' + (last.at - 199 * 20) + ' ms after it was made');
});

test('watch choices filter frames before decode, survive reconnect and stop screen audio', () => {
  const w = worker();
  const view = (cam, screen, on = true) => w.message({ t: 'view', on, watch: { cam, screen } });
  const send = (uid, kind) => {
    const b = new ArrayBuffer(28), d = new DataView(b);
    d.setUint8(0, 1); d.setUint8(1, kind); d.setUint32(4, uid, true);
    w.onBinary(b);
  };
  const reconnect = () => {
    w.connect();
    w.env.socket.onopen();
    const first = JSON.parse(w.env.sent.at(-1));
    w.env.socket.onmessage({ data: '{"t":"opened"}' });
    w.env.socket.onmessage({ data: '{"t":"clock","c":0,"s":0}' });
    return first.watch;
  };
  assert.deepEqual(reconnect(), { cam: [], screen: [] });
  send(9, 1); send(9, 2); send(9, 3);
  assert.equal(w.shows.size, 0);
  assert.equal(w.env.sent.filter((b) => b.byteLength === 9).length, 3);
  view([8], [9]);
  assert.deepEqual(JSON.parse(w.env.sent.at(-1)), { t: 'view', on: true, watch: { cam: [8], screen: [9] } });
  assert.deepEqual(reconnect(), { cam: [8], screen: [9] });
  send(9, 1); send(8, 1); send(8, 2); send(9, 2);
  assert.deepEqual([...w.shows.keys()], ['8|cam', '9|screen']);
  view([8], []);
  send(9, 3); send(9, 2);
  assert.deepEqual([...w.shows.keys()], ['8|cam']);
  view([], [9], false);
  send(9, 2);
  assert.equal(w.shows.size, 0);
  send(9, 3);
  assert.deepEqual([...w.shows.keys()], ['9|screen']);
});

function withLayers(layers = true) {
  const w = worker(), e = w.env;
  w.message({ t: 'open' });
  e.socket.onopen();
  const receive = (m) => e.socket.onmessage({ data: JSON.stringify(m) });
  receive({ t: 'opened', layers });
  receive({ t: 'clock', c: 0, s: 0 });
  const audience = (...modes) => receive({ t: 'audience', cam: [],
    screen: modes.map((quality, i) => ({ user: i + 2, quality, paused: quality === 3 })) });
  return { w, e, receive, audience };
}

test('only watched qualities use encoders and an upload is shared by viewers on the same quality', async () => {
  const { w, e, audience } = withLayers();
  w.message({ t: 'send', kind: 2, fps: 60 });
  const c = w.casts.get(2);
  const run = (ms) => share(w, c, ms, t => t % 16 === 0);
  await run(1000);
  e.stats();
  assert.equal(e.encoders, 0);
  assert.equal(e.posts.at(-1).sending[2].idle, true);
  audience(2, 2);
  await settle();
  await run(1000);
  e.stats();
  const low = e.posts.at(-1).sending[2];
  assert.equal(e.encoders, 1);
  assert.deepEqual([low.quality, low.w, low.h, low.want], [2, 640, 360, 15]);
  assert.ok(low.fresh > 55 && low.fps >= 14 && low.fps <= 16);
  assert.ok(e.encoded.every(f => f.w === 640 && f.h === 360));
  audience(0, 1, 2, 1, 2);
  await settle();
  e.sent.length = 0;
  await run(1000);
  e.stats();
  const full = e.posts.at(-1).sending[2];
  assert.equal(e.encoders, 3);
  assert.deepEqual([full.quality, full.w, full.h, full.want], [0, 1920, 1080, 60]);
  const packets = e.sent.filter(x => x.byteLength);
  assert.equal(full.bps, packets.reduce((n, b) => n + b.byteLength * 8, 0));
  for (const [tier, fps] of [60, 30, 15].entries()) {
    const count = packets.filter(b => new DataView(b).getUint8(2) >> 4 === tier).length;
    assert.ok(Math.abs(count - fps) <= 2, 'tier ' + tier + ' sent ' + count);
  }
  e.size = 700000;
  await run(300);
  assert.ok(w.out.length);
  audience(3);
  assert.equal(w.out.length, 0);
  assert.equal(c.variants.size, 0);
  assert.equal(c.active, false);
  assert.ok(c.last);
});

test('audio-only viewers keep one screen sound upload and the last viewer leaving stops it', () => {
  const { w, e, audience } = withLayers();
  w.message({ t: 'sendsound', readable: { getReader() { return { read: async () => ({ done: true }) }; } } });
  const audio = () => e.audio({ timestamp: 0, byteLength: 10, copyTo() {} });
  const count = () => e.sent.filter(x => x.byteLength && new DataView(x).getUint8(1) === 3).length;
  audio();
  assert.equal(count(), 0);
  audience(1, 2, 3); audio();
  assert.equal(count(), 1);
  audience(3); audio();
  assert.equal(count(), 2);
  audience(); audio();
  assert.equal(count(), 2);
});

test('switches reject late video, preserve shared sound and pause everything except the visible PiP', () => {
  const { w, e } = withLayers();
  const watch = { cam: [7], screen: [7, 8] };
  const view = (tier, on = true, visible = true, pip = null) => {
    w.message({ t: 'view', on, visible, watch, quality: { '7|screen': tier, '7|cam': 1 }, pip });
    return JSON.parse(e.sent.at(-1));
  };
  const packet = (uid, kind, tier) => {
    const b = new ArrayBuffer(28), d = new DataView(b);
    d.setUint8(0, 1); d.setUint8(1, kind); d.setUint32(4, uid, true);
    d.setUint8(2, (tier << 4) | 3);
    w.onBinary(b);
  };
  assert.deepEqual(view(2).watch.modes, { 7: [1, 2] });
  packet(7, 2, 0);
  assert.equal(w.shows.size, 0);
  packet(7, 2, 2);
  const screen = w.shows.get('7|screen');
  assert.equal(screen.store.length, 1);
  w.message({ t: 'refresh', k: '7|screen' });
  screen.ashare = 4;
  screen.ears.push({ at: -100 });
  view(1);
  packet(7, 2, 2);
  assert.equal(screen.store.length, 0);
  assert.equal(screen.ashare, 4);
  packet(7, 2, 1);
  assert.equal(screen.store.length, 1);
  assert.equal(screen.ears.length, 1);
  screen.delivered();
  assert.equal(e.posts.at(-1).t, 'resumed');
  const pip = view(1, false, false, '7|screen');
  assert.equal(pip.on, true);
  assert.deepEqual(pip.watch.modes, { 7: [3, 1], 8: [0, 3] });
  assert.equal(screen.store.length, 1);
  packet(7, 1, 1); packet(8, 2, 0);
  assert.equal(w.shows.size, 1);
  packet(8, 3, 0);
  assert.ok(w.shows.has('8|screen'));
  w.connect(); e.socket.onopen();
  assert.deepEqual(JSON.parse(e.sent.at(-1)).watch, pip.watch);
  assert.equal(view(1, true, false, '99|screen').on, false);
  assert.equal(screen.store.length, 0);
});

test('reduced layers never upscale portrait video and canceled setup cannot restart an upload', async () => {
  const { w, e, audience } = withLayers();
  audience(2);
  w.message({ t: 'send', kind: 2, fps: 10 });
  const c = w.casts.get(2);
  c.feed(pic(320, 480));
  audience();
  await settle();
  assert.equal(e.encoders, 0);
  audience(2);
  await settle();
  e.t = 100; c.tick(100);
  assert.deepEqual([e.encoded[0].w, e.encoded[0].h, c.variants.get(2).fps], [320, 480, 10]);
  e.t = 200; c.feed(pic(1080, 1920));
  await settle();
  e.t = 300; c.feed(pic(1080, 1920));
  assert.deepEqual([e.encoded.at(-1).w, e.encoded.at(-1).h], [360, 640]);
});

test('legacy hosts report an unsupported quality instead of leaving the player frozen', () => {
  const { w, e } = withLayers(false);
  w.message({ t: 'view', on: true, watch: { cam: [2], screen: [] }, quality: { '2|cam': 1 } });
  assert.ok(e.posts.some(m => m.t === 'qualityerror' && m.uid === 2 && m.kind === 1 && m.quality === 1));
  assert.equal(JSON.parse(e.sent.at(-1)).watch.modes, undefined);
});

test('frames that come before the first clock answer are counted', () => {
  const w = worker();
  w.connect();
  const s = w.env.socket, acks = () => w.env.sent.filter((b) => b.byteLength === 9).map((b) => new DataView(b).getFloat64(1, true));
  const b = new ArrayBuffer(1000); new DataView(b).setUint8(0, 1); new DataView(b).setUint8(1, 2);
  s.onmessage({ data: '{"t":"opened"}' });
  s.onmessage({ data: b });
  s.onmessage({ data: '{"t":"clock","c":0,"s":0}' });
  s.onmessage({ data: b.slice(0) });
  assert.deepEqual(acks(), [1000, 2000]);
});

function viewer(direct = false) {
  const w = worker(), e = w.env;
  w.message({ t: 'open', direct });
  const view = (screen, on = true, visible = true, cam = []) => w.message({ t: 'view', on, visible, watch: { cam, screen } });
  view([9]); e.socket.onopen();
  e.socket.onmessage({ data: '{"t":"opened"}' });
  e.socket.onmessage({ data: '{"t":"clock","c":0,"s":0}' });
  const sample = (time) => { e.t = time; e.stats(); return e.posts.at(-1); };
  const requests = () => e.sent.filter((m) => typeof m === 'string').map(JSON.parse).filter((m) => m.t === 'refresh');
  return { w, e, view, sample, requests };
}

test('no first frame triggers a targeted refresh with backoff, canceled on stop or hide', () => {
  const { w, e, sample, view, requests } = viewer();
  sample(4999); assert.equal(requests().length, 0);
  sample(5000); sample(10000);
  assert.deepEqual(requests(), [{ t: 'refresh', user: 9, kind: 2 }]);
  sample(15000); assert.equal(requests().length, 2);
  view([9], false); sample(50000);
  view([9], true, false); sample(100000);
  view([9]); sample(101000);
  assert.equal(requests().length, 2);
  view([]); sample(160000); w.message({ t: 'refresh', k: '9|screen' });
  assert.equal(requests().length, 2);
  assert.equal(e.posts.filter((m) => m.t === 'recovering').length, 2);
});

test('a frozen screen discards stale video, keeps audio and resumes at the next key frame', () => {
  const { w, e, sample, view, requests } = viewer();
  view([9], true, true, [9]);
  const s = new w.Show(9, 2), cam = new w.Show(9, 1);
  w.shows.set('9|screen', s); w.shows.set('9|cam', cam);
  const frame = (num, at, key) => ({ num, size: 22, at, flags: key ? 3 : 0, share: 8, lane: 0, data: new Uint8Array(4),
    info: key ? { codec: 'avc1.640034', w: 1280, h: 720, fps: 30, captured: 29.8, encoded: 30 } : null });
  e.t = 10; s.take(frame(0, 1, true));
  e.t = 200; s.tick(200);
  assert.equal(sample(1000).showing['9|screen'].captured, 29.8);
  e.t = 5000;
  cam.show({ ...pic(), timestamp: 5000000 });
  s.hearFrame({ info: { rate: 48000, ch: 1 }, at: 4990, share: 7, size: 400 });
  const stalled = sample(5300);
  assert.equal(stalled.showing['9|screen'].bps, 0, 'shared audio is separate from video bitrate');
  assert.equal(s.ears.length, 1);
  assert.ok(s.wait && s.decs.length === 0);
  assert.deepEqual(requests(), [{ t: 'refresh', user: 9, kind: 2 }]);
  s.take(frame(1, 5290, false)); assert.equal(s.store.length, 0);
  s.take(frame(2, 5290, true));
  e.t = 5600; s.tick(e.t);
  assert.ok(e.posts.some((m) => m.t === 'resumed' && m.kind === 2));
  assert.equal(sample(6000).refreshes['9|screen'], 1);
});

test('a blocked track writer cannot accumulate frames or count failed writes as delivery', async () => {
  const { w, sample, requests } = viewer(true);
  const s = new w.Show(9, 2);
  w.shows.set('9|screen', s);
  let writes = 0, aborted = 0;
  s.writer = { write() { writes++; return new Promise(() => {}); }, async abort() { aborted++; } };
  for (let i = 0; i < 50; i++) s.show({ ...pic(), timestamp: 0 });
  assert.equal(sample(1000).showing['9|screen'].fps, 0);
  assert.equal(writes, 4);
  sample(5000); assert.equal(aborted, 1); assert.equal(requests().length, 1);
  w.message({ t: 'out', k: '9|screen', writable: { getWriter: () => ({ async write() {} }) } });
  s.show({ ...pic(), timestamp: 5100000 }); await settle();
  assert.equal(sample(6000).showing['9|screen'].fps, 1);
});

test('silent media socket retries once and ignores late replies from the superseded socket', () => {
  const { e, sample } = viewer();
  const first = e.socket;
  for (let i = 0; i < 7; i++) e.clock();
  assert.equal(first.readyState, 3);
  assert.equal(e.retry.ms, 300);
  assert.equal(sample(15000).rtt, null);
  e.retry.fn(); e.socket.onopen();
  assert.deepEqual(JSON.parse(e.sent.at(-1)).watch.screen, [9]);
  first.onmessage({ data: '{"t":"clock","c":0,"s":0}' });
  assert.equal(sample(16000).rtt, null);
  e.socket.onmessage({ data: '{"t":"clock","c":15968,"s":15984}' });
  assert.equal(sample(17000).rtt, 32);
});

test('full frames report recent captured and encoded rates separately on a still screen', async () => {
  const w = worker(), e = w.env, c = new w.Cast(2, 30);
  w.casts.set(2, c);
  await share(w, c, 1000, (t) => t < 250 && t % 33 === 0); e.stats();
  await share(w, c, 1000, () => false); e.stats();
  const sent = e.posts.at(-1).sending[2];
  assert.equal(sent.fresh, 0); assert.ok(sent.fps >= 29);
  c.wantKey = true;
  await share(w, c, 250, () => false);
  const lastKey = e.sent.filter((b) => new DataView(b).getUint8(2) & 1).at(-1);
  const info = JSON.parse(new TextDecoder().decode(new Uint8Array(lastKey, 24, new DataView(lastKey).getUint16(20, true))));
  assert.equal(info.captured, 0); assert.equal(info.encoded, sent.fps);
});

test('desktop encoder that stops producing output is restarted without recapturing', async () => {
  const w = worker(), c = new w.Cast(2, 30);
  w.env.hold = true;
  await share(w, c, 2450, (t) => t % 33 === 0);
  w.env.hold = false; await settle();
  await share(w, c, 500, (t) => t % 33 === 0);
  assert.ok(w.env.encoders >= 2 && w.env.sent.length > 0);
});

test('a phone\'s picture is sent as it lies, with how to turn it, and shown upright', async () => {
  const w = worker(), cast = new w.Cast(1, 30), b = worker();
  const lying = () => ({ ...pic(1080, 1920), rotation: 90 });
  for (let i = 0; i < 300; i++) { w.env.t++; if (i % 30 === 0) cast.feed(lying()); cast.tick(w.env.t); await settle(); }
  const a = w.env.encoded;
  assert.ok(a.length > 5);
  assert.ok(a.every((e) => e.w === 1920 && e.h === 1080 && e.rot === 0 && e.fw === 1920));
  // Turning the phone starts again, with the new turn.
  for (let i = 0; i < 100; i++) { w.env.t++; if (i % 30 === 0) cast.feed(pic()); cast.tick(w.env.t); await settle(); }
  const infos = w.env.sent.filter((x) => x instanceof ArrayBuffer || x.byteLength).map((x) => { const d = new DataView(x), n = d.getUint16(20, true); return n ? JSON.parse(Buffer.from(x, 24, n).toString()).rot || 0 : null; }).filter((x) => x != null);
  assert.equal(infos[0], 90); assert.equal(infos[infos.length - 1], 0);
  const show = new b.Show(7, 1);
  show.info = { rot: 90 };
  show.show({ ...pic(), timestamp: 0, rotation: 0 });
  assert.deepEqual([...show.size], [1080, 1920]);
});

test('no delay: on a slow upload pictures get less sharp, then fewer, and never wait', async () => {
  const w = worker();
  w.setLate(0);
  w.env.size = 20000; // 30 a second are far more than the connection takes
  const cast = new w.Cast(2, 30);
  let sent = 0, total = 0, worst = 0;
  const way = [];
  for (let i = 0; i < 8000; i++) {
    w.env.t++;
    if (i % 16 === 0) cast.feed(pic());
    if (i % 4 === 0) cast.tick(w.env.t);
    if (i < 60) await settle();
    for (; sent < w.env.sent.length; sent++) way.push([w.env.t, w.env.sent[sent].byteLength]);
    // The connection carries one picture in 100 ms.
    if (i % 100 === 0 && way.length) { total += way.shift()[1]; w.onAck(total, w.env.t); }
    if (way.length) worst = Math.max(worst, w.env.t - way[0][0]);
  }
  const last = w.env.encoded[w.env.encoded.length - 1].opts.avc.quantizer;
  assert.equal(last, 44);
  assert.ok(worst < 1200, 'waited ' + worst + ' ms');
  assert.equal(w.env.posts.filter((p) => p.t === 'sendskipped').length, 0);
  // Plenty of room again: back to sharp.
  for (let i = 0; i < 20000; i++) {
    w.env.t++;
    if (i % 16 === 0) cast.feed(pic());
    if (i % 4 === 0) cast.tick(w.env.t);
    for (; sent < w.env.sent.length; sent++) way.push([0, w.env.sent[sent].byteLength]);
    while (way.length) total += way.shift()[1];
    w.onAck(total, w.env.t);
  }
  assert.equal(w.env.encoded[w.env.encoded.length - 1].opts.avc.quantizer, 23);
});

test('up to 30 seconds: nothing is left out before that', async () => {
  const w = worker();
  w.setLate(30000);
  w.env.size = 200000;
  const cast = new w.Cast(2, 30);
  for (let i = 0; i < 28000; i++) { w.env.t++; if (i % 33 === 0) cast.feed(pic()); if (i % 4 === 0) cast.tick(w.env.t); if (i < 60) await settle(); }
  assert.equal(w.env.posts.filter((p) => p.t === 'sendskipped').length, 0);
  assert.ok(w.env.encoded.every((e) => e.opts.avc.quantizer === 23));
  for (let i = 0; i < 8000; i++) { w.env.t++; if (i % 33 === 0) cast.feed(pic()); if (i % 4 === 0) cast.tick(w.env.t); }
  assert.ok(w.env.posts.some((p) => p.t === 'sendskipped' && p.max === 30000));
});

test('no delay: late answers alone do not make the picture worse', async () => {
  const w = worker();
  w.setLate(0);
  const cast = new w.Cast(1, 30), back = [];
  let sent = 0, total = 0;
  for (let i = 0; i < 20000; i++) {
    w.env.t++;
    if (i % 33 === 0) cast.feed(pic());
    if (i % 4 === 0) cast.tick(w.env.t);
    if (i < 60) await settle();
    // There in 10 ms; after 2 seconds the answers need 900 ms because the
    // download is full, which the clock's answers see as well.
    for (; sent < w.env.sent.length; sent++) { total += w.env.sent[sent].byteLength; back.push([w.env.t + (i > 2000 ? 900 : 20), total, w.env.t + 10]); }
    if (i === 3500) w.onClock({ c: w.env.t - 900, s: w.env.t - 890 });
    while (back.length && back[0][0] <= w.env.t) { const b = back.shift(); w.onAck(b[1], b[2]); }
  }
  // A short dip when it begins is fine; then it has to see through it.
  assert.equal(w.env.encoded.at(-1).opts.avc.quantizer, 23);
});

test('switching to no delay leaves the old backlog behind', async () => {
  const w = worker();
  w.setLate(30000);
  w.env.size = 200000;
  const cast = new w.Cast(1, 30);
  const run = async (ms) => { for (let i = 0; i < ms; i++) { w.env.t++; if (i % 33 === 0) cast.feed(pic()); if (i % 4 === 0) cast.tick(w.env.t); if (w.env.t < 60) await settle(); } };
  await run(10000);
  assert.ok(w.out.length > 200);
  w.message({ t: 'late', ms: 0 });
  assert.equal(w.out.length, 0);
});

test('no delay: a second stall right after the first is noticed at once', async () => {
  const w = worker();
  w.setLate(0);
  const cast = new w.Cast(1, 30), way = [];
  let sent = 0, total = 0;
  // Nothing arrives from 3 to 6 s, nor from 6.5 s on.
  const stuck = (i) => (i >= 3000 && i < 6000) || i >= 6500;
  let before = 0;
  for (let i = 0; i < 8000; i++) {
    w.env.t++;
    if (i % 33 === 0) cast.feed(pic());
    if (i % 4 === 0) cast.tick(w.env.t);
    if (i < 60) await settle();
    for (; sent < w.env.sent.length; sent++) { total += w.env.sent[sent].byteLength; way.push(total); }
    if (i === 6000) w.onClock({ c: w.env.t - 3000, s: w.env.t - 10 });
    if (!stuck(i)) while (way.length) w.onAck(way.shift(), w.env.t);
    if (i === 6900) before = w.env.encoded.length;
  }
  assert.ok(w.env.encoded.length - before < 3, 'still encoded ' + (w.env.encoded.length - before));
});

test('answers with and without the time of arrival both count', () => {
  const w = worker();
  const ack = (total, ...at) => { const b = new ArrayBuffer(9 + at.length * 8), d = new DataView(b); d.setUint8(0, w.ACK); d.setFloat64(1, total, true); if (at.length) d.setFloat64(9, at[0], true); return b; };
  w.onBinary(ack(0)); // from an older host
  assert.equal(w.lag(), 0);
  w.onBinary(ack(0, 5));
  assert.equal(w.lag(), 0);
});

test('iPhone: one encoder, at most 3 pictures in it, and it recovers when nothing comes out', async () => {
  const w = worker(); w.setSmall();
  const cast = new w.Cast(1, 30);
  await share(w, cast, 1000, (t) => t % 33 === 0);
  assert.equal(w.env.encoders, 1);
  assert.equal(w.env.encoded[0].opts.avc, undefined, 'a bit rate, not a sharpness');
  w.env.hold = true;
  const a = w.env.encoded.length;
  await share(w, cast, 1500, (t) => t % 33 === 0);
  assert.equal(w.env.encoded.length - a, 3, 'no more until one comes out');
  assert.equal(w.env.encoders, 1, 'and no second encoder');
  // One out, one in.
  w.env.held.shift()();
  await share(w, cast, 200, (t) => t % 33 === 0);
  assert.equal(w.env.encoded.length - a, 4);
  // Nothing for 2 seconds: started again, with a full picture.
  w.env.hold = false;
  for (let i = 0; i < 4000; i++) { w.env.t++; if (w.env.t % 33 === 0) { cast.feed(pic()); await settle(); } }
  assert.equal(w.env.encoders, 2);
  const after = w.env.encoded.slice(a + 4);
  assert.ok(after[0].key && after.length > 40, after.length + ' pictures after it');
});

test('iPhone: a slow camera gives fewer pictures, not repeated ones, at the right times', async () => {
  const w = worker(); w.setSmall();
  const cast = new w.Cast(1, 30);
  await share(w, cast, 55, (t) => t % 10 === 0);
  await share(w, cast, 445, (t) => t % 100 === 0);
  const a = w.env.encoded.length;
  for (let i = 0; i < 3000; i++) {
    w.env.t++;
    if (w.env.t % 100 === 0) { cast.feed(pic()); const e = w.env.encoded.at(-1); assert.ok(Math.abs(e.at - w.env.t) < 34, 'made now, not in the past'); }
    if (w.env.t % 4 === 0) cast.tick(w.env.t);
  }
  assert.equal(w.env.encoded.length - a, 30);
  // Uneven, but as many as chosen: all of them are sent.
  const w2 = worker(); w2.setSmall();
  const c2 = new w2.Cast(1, 30);
  await share(w2, c2, 500, (t) => t % 33 === 0 || t === 20 || t === 50);
  const b = w2.env.encoded.length;
  let fed = 0;
  await share(w2, c2, 3300, (t) => { const yes = t % 66 === 0 || t % 66 === 43; fed += yes; return yes; });
  assert.ok(w2.env.encoded.length - b >= fed * 0.9, (w2.env.encoded.length - b) + ' of ' + fed);
});

test('every picture from the page is answered, also with nowhere to go', () => {
  const w = worker();
  let closed = 0;
  w.message({ t: 'frame', kind: 1, frame: { ...pic(), close() { closed++; } } });
  assert.equal(closed, 1);
  assert.equal(w.env.posts.filter((m) => m.t === 'took' && m.kind === 1).length, 1);
});

test('iPhone: pictures wait for the page to draw, and only a few are kept', () => {
  const w = worker(); w.setSmall();
  const s = new w.Show(7, 1);
  w.shows.set('7|cam', s);
  let closed = 0;
  const f = () => ({ displayWidth: 3840, displayHeight: 2160, timestamp: 0, close() { closed++; } });
  for (let i = 0; i < 10; i++) s.show(f());
  const pics = () => w.env.posts.filter((m) => m.t === 'pic').length;
  assert.equal(pics(), 2); assert.equal(closed, 8);
  w.message({ t: 'drawn', k: '7|cam' });
  s.show(f());
  assert.equal(pics(), 3);
});

test('iPhone: pictures the encoder leaves out do not take up places', async () => {
  const w = worker(); w.setSmall();
  const cast = new w.Cast(1, 30);
  await share(w, cast, 1000, (t) => t % 33 === 0);
  const sent = w.env.sent.length;
  // Every fourth picture never comes out.
  w.env.hold = true;
  for (let i = 0; i < 6000; i++) {
    w.env.t++;
    if (w.env.t % 33) continue;
    cast.feed(pic());
    const out = w.env.held.shift();
    if (out && i % 4) out();
  }
  assert.equal(w.env.encoders, 1, 'never started again');
  const nums = w.env.sent.slice(sent).filter((b) => b.byteLength >= 24).map((b) => new DataView(b).getUint32(8, true));
  assert.ok(nums.length > 100);
  for (let i = 1; i < nums.length; i++) assert.equal(nums[i], nums[i - 1] + 1, 'numbers without gaps');
});

test('iPhone: an encoder that never starts is tried again, and then reported', async () => {
  const w = worker(); w.setSmall(); w.env.hold = true;
  const cast = new w.Cast(1, 30);
  for (let i = 0; i < 20000; i++) { w.env.t++; if (w.env.t % 33 === 0) { cast.feed(pic()); await settle(); } }
  assert.equal(w.env.encoders, 6);
  assert.equal(w.env.posts.filter((m) => m.t === 'noencoder').length, 1);
});

test('iPhone: half the chosen rate still moves evenly, and an overload is told', async () => {
  const w = worker(); w.setSmall();
  const cast = new w.Cast(1, 60);
  let k = 0;
  await share(w, cast, 3000, (t) => t === 20 || t === 40 || t === 50 || t % 33 === (k++ % 3));
  const at = w.env.encoded.slice(10).map((e) => e.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] < 50, String(at[i] - at[i - 1]));
  w.env.hold = true;
  for (let i = 0; i < 1500; i++) { w.env.t++; if (w.env.t % 16 === 0) cast.feed(pic()); }
  assert.equal(w.env.posts.filter((m) => m.t === 'tooslow').length >= 1, true);
});

test('iPhone: times that come back a little off do not hold up sending', async () => {
  for (const off of [-3, 3]) {
    const w = worker(); w.setSmall(); w.env.off = off;
    const cast = new w.Cast(1, 30);
    await share(w, cast, 60, (t) => t % 20 === 0);
    const a = w.env.encoded.length;
    await share(w, cast, 6600, (t) => t % 33 === 0);
    assert.equal(w.env.encoders, 1);
    assert.ok(w.env.encoded.length - a > 190, (w.env.encoded.length - a) + ' pictures');
  }
});
