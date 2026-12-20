// Run with node --test tests/media-worker.test.cjs. Runs the real worker code
// with a clock and an encoder of our own.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(require.resolve('../web/media-worker.js'), 'utf8');
function worker() {
  const env = { t: 0, encoded: [], sent: [], posts: [] };
  class VideoFrame {
    constructor(src, init) { this.displayWidth = src.displayWidth; this.displayHeight = src.displayHeight; this.timestamp = init.timestamp; }
    close() {}
  }
  class VideoEncoder {
    static async isConfigSupported(config) { return { supported: true, config }; }
    constructor(cb) { this.cb = cb; this.encodeQueueSize = 0; this.state = 'configured'; }
    configure(cfg) { this.cfg = cfg; }
    encode(f, o) {
      env.encoded.push({ at: f.timestamp / 1000, w: this.cfg.width, h: this.cfg.height, key: o.keyFrame, opts: o });
      this.cb.output({ type: o.keyFrame ? 'key' : 'delta', timestamp: f.timestamp, byteLength: env.size || 10, copyTo() {} });
    }
    close() { this.state = 'closed'; }
  }
  const self = { postMessage: (m) => env.posts.push(m) };
  const api = vm.runInNewContext('(() => {' + code + '\nreturn { Cast, Show, shows, casts, out, onAck, onBinary, connect() { open = false; connect(); }, setup() { offset = 0; open = true; ws = { send: (b) => env.sent.push(b) }; } }; })()', {
    self, env, VideoFrame, VideoEncoder, TextEncoder, TextDecoder, setInterval() {}, setTimeout() {}, performance: { now: () => env.t, timeOrigin: 0 },
    VideoDecoder: class { constructor(cb) { this.cb = cb; this.state = 'configured'; } configure() {} decode(c) { this.cb.output({ timestamp: c.timestamp, displayWidth: 1280, displayHeight: 720, close() {} }); } close() {} },
    WebSocket: class { constructor() { env.socket = this; this.readyState = 1; } send(b) { env.sent.push(b); } },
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
