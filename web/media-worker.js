'use strict';
// Camera and screen sharing, outside the page's own thread so that a busy
// or hidden window does not hold it up (see src/media.rs for the idea).
//
// Sending: a single capture supplies only the qualities being watched.
// All viewers of a given quality share its encoder and one upload.
// With "No delay" chosen, pictures are sharp as long as the upload can
// carry them, and never wait.
// Receiving: keeps a short, growing and shrinking store of frames, so that
// an uneven network shows up as delay and not as lost or blurry pictures.

const FRAME = 1, ACK = 2, HEAD = 24;
const KEY = 1, LANEKEY = 2;
const CAMERA = 1, SCREEN = 2, SOUND = 3, VOICE = 4;
// Flags 4–5 are the layer number. Original uses zero, including older peers.
const LAYER_SHIFT = 4;
const LAYERS = [null, { w: 1280, h: 720, fps: 30, bitrate: 2200000 }, { w: 640, h: 360, fps: 15, bitrate: 450000 }];
const whatFor = (kind) => kind === CAMERA ? 'cam' : 'screen';
const outputId = (kind, quality) => kind | (quality << LAYER_SHIFT);
// How far behind a picture may fall before it jumps to live is the sender's
// choice and travels with each frame. 0: live, it never waits.
const LIVE = 4, LONG = 8;
const limitOf = (flags) => (flags & LIVE ? 0 : flags & LONG ? 30000 : 10000);
let late = 10000;
const lateFlag = () => (late === 0 ? LIVE : late > 10000 ? LONG : 0);
const LIVE_JUMP = 700; // ms; what "never waits" allows for a short hiccup
const KEY_EVERY = 2000; // ms between full pictures, where a jump can land
const QP = { avc: 23, av1: 96, vp9: 30 }; // sharpness: lower is sharper and larger
const QP_MAX = { avc: 44, av1: 210, vp9: 56 }; // the least sharp, for a live picture on a slow connection
// Phones hand over the picture as the sensor sees it, with a note of how to turn it.
const CAN_TURN = 'rotation' in VideoFrame.prototype;
const MIN_FLIGHT = 512 * 1024, MAX_FLIGHT = 24 * 1024 * 1024;

let ws = null, url = '', key = '', open = false, stopped = false, retry = 0;
// On an iPhone or iPad. Safari ends a page that takes too much memory, and
// there every picture is a full copy, so only a few may exist at a time.
let small = false;
const HELD = 3; // pictures given to the encoder that have not come out yet
const STUCK = 2000; // ms without one coming out, before it is set up again
let view = true, visible = true, direct = false;
// Listen to the call independently of the pictures the viewer chooses.
let watch = { cam: [], screen: [] };
let audience = null; // null until the host confirms support, including legacy hosts
let layered = null, choices = {}, only = null;
const qualityOf = (k) => layered !== false && (choices[k] === 1 || choices[k] === 2) ? choices[k] : 0;
const viewing = (k) => view && visible && (!only || k === only);
const soundWanted = () => !audience || audience.screen.length > 0;

// Quality maps never grant access to a stream. Only an explicit watch does.
function wireWatch() {
  const modes = {};
  for (const what of ['cam', 'screen']) for (const uid of watch[what]) {
    const k = uid + '|' + what;
    const q = only && only !== k ? 3 : qualityOf(k);
    if (q) (modes[uid] ||= [0, 0])[what === 'cam' ? 0 : 1] = q;
  }
  return Object.keys(modes).length ? { ...watch, modes } : watch;
}
function checkSupport() {
  if (layered !== false) return;
  for (const [k, quality] of Object.entries(choices)) {
    if (!quality) continue;
    const [uid, what] = k.split('|');
    if (watch[what]?.includes(+uid)) post({ t: 'qualityerror', uid: +uid, kind: what === 'cam' ? CAMERA : SCREEN, quality });
  }
}
function setAudience(m) {
  audience = m;
  for (const c of casts.values()) c.sync();
  if (!soundWanted()) discardOutput(SOUND);
  if (m) post(m);
}
// A second copy of this worker, with its own connection, carries voice for
// people whose PCs cannot reach each other directly: live, so late sound is
// left out instead of kept.
let voice = false, to = [];
const post = (m, t) => self.postMessage(m, t || []);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const now = () => performance.now();

// ---- the server's clock ----
// Both sides stamp and play frames by the server's clock. The answer that
// came back fastest says best how far ours is off.
let offset = null, clocks = [];
// How long something takes to the host: its clock there minus ours here, so
// only differences mean something. The smallest of the minute before and of
// this one is the empty way. Answers are not part of it: those wait behind
// what we watch, which says nothing about what we send.
let ways = [Infinity, Infinity], wayAt = 0, way = 0, trip = 0, heard = -1e9;
function onWay(w) {
  const t = now();
  if (t - wayAt > 60000) { ways = [ways[1], Infinity]; wayAt = t; }
  ways[1] = Math.min(ways[1], w);
  return w - Math.min(ways[0], ways[1]);
}
const serverNow = () => now() + offset;
function onClock(m) {
  const t = now(), rtt = t - m.c;
  // Without what it waited on the way there: how long answers take.
  const back = Math.max(0, rtt - onWay(m.s - m.c));
  clocks.push({ rtt, back, off: m.s + rtt / 2 - t });
  if (clocks.length > 15) clocks.shift();
  const best = clocks.reduce((a, b) => (b.rtt < a.rtt ? b : a));
  // Moved gently: a jump would show as a hiccup in what is playing.
  if (offset == null || Math.abs(best.off - offset) > 500) offset = best.off;
  else offset += clamp(best.off - offset, -2, 2);
}

// ---- connection ----
function connect() {
  if (stopped) return;
  ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  got = 0; // frames can arrive before the first clock answer
  const me = ws;
  me.silent = 0;
  me.onopen = () => {
    if (me === ws) me.send(JSON.stringify({ t: 'open', key, voice, layers: !voice, on: view, watch: voice ? undefined : wireWatch() }));
  };
  me.onmessage = (e) => {
    if (me !== ws) return;
    me.silent = 0;
    if (typeof e.data !== 'string') return onBinary(e.data);
    const m = JSON.parse(e.data);
    if (m.t === 'clock') { onClock(m); if (!open) ready(); }
    else if (m.t === 'opened') {
      clocks = []; ways = [Infinity, Infinity]; wayAt = now(); way = trip = 0;
      if (!voice) {
        layered = !!m.layers;
        setAudience(layered ? { t: 'audience', cam: [], screen: [] } : null);
        checkSupport();
      }
      askClock(); askClock();
      if (!view) tell({ t: 'view', on: false, watch: wireWatch() });
      if (voice) tell({ t: 'to', users: to });
    }
    else if (m.t === 'audience' && layered) setAudience(m);
    else if (m.t === 'qualityerror') post(m);
    else if (m.t === 'key') {
      const source = casts.get(m.kind), c = m.quality ? source?.variants.get(m.quality) : source;
      if (c) c.wantKey = true;
    }
    else if (m.t === 'pressure') { const c = casts.get(m.kind); if (c) c.pressed = now(); }
    else if (m.t === 'skipped' || m.t === 'viewerslow') post(m);
  };
  me.onclose = () => {
    if (me !== ws) return;
    open = false; ws = null;
    clocks = [];
    if (!stopped) post({ t: 'link', state: 'reconnecting' });
    if (voice) { voiceIn.clear(); voiceBytes = 0; }
    out.length = 0; outBytes = 0; flying.length = 0;
    if (!stopped) setTimeout(connect, Math.min(5000, 300 * 2 ** retry++));
  };
}
function ready() {
  open = true; retry = 0;
  post({ t: 'link', state: 'connected' });
  for (const p of progress.values()) p.since = now();
  sent = acked = 0; marks = []; flight = MIN_FLIGHT; flying.length = 0;
  for (const c of casts.values()) for (const stream of [c, ...c.variants.values()]) stream.wantKey = true;
}
const tell = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
const askClock = () => tell({ t: 'clock', c: now() });
setInterval(() => {
  if (!ws || stopped) return;
  if (++ws.silent <= 6) return askClock();
  const dead = ws;
  dead.onclose();
  dead.close();
}, 2000);

// ---- sending queue ----
// About one second of what the connection carries is handed over at a
// time. The rest waits here, where it can still be skipped.
const out = []; // { buf, at, key, kind, t }
const flying = []; // [when it was made, `sent` after it]: on its way to the host
// How much longer than usual pictures take to the host: the last one that
// arrived, or the oldest still under way once its answer is overdue.
function lag() {
  const t = now(), old = flying.length ? flying[0][0] : out.length ? out[0].t : t;
  const rtt = Math.max(trip, clocks.length ? clocks[clocks.length - 1].back : 0);
  return Math.max(t - heard < 400 ? way : 0, t - old - rtt);
}
let outBytes = 0, sent = 0, acked = 0, marks = [], flight = MIN_FLIGHT;
function discardOutput(id) {
  if (!out.length) return;
  const keep = out.filter((i) => i.kind !== id);
  out.length = 0; out.push(...keep);
  outBytes = out.reduce((n, i) => n + i.buf.byteLength, 0);
}
function push(buf, at, isKey, kind) {
  if (!open) return;
  out.push({ buf, at, key: isKey, kind, t: now() }); outBytes += buf.byteLength;
  const behind = serverNow() - out[0].at;
  if (behind > (late || 1500)) {
    // Each layer must restart at its own full picture. Shared sound is
    // uploaded once, including when everyone chose a smaller picture.
    const from = new Map();
    for (const i of out) if (i.key) from.set(i.kind, i.at);
    for (const [id, start] of from) if ((id & 15) === SCREEN) from.set(SOUND, Math.min(start, from.get(SOUND) ?? Infinity));
    const oldest = out[0].at;
    const keep = out.filter((i) => i.at >= (from.get(i.kind) ?? (i.kind === SOUND ? serverNow() - 1000 : -Infinity)));
    if (keep.length < out.length && keep.length && keep[0].at - oldest > 1000) {
      out.length = 0; out.push(...keep);
      outBytes = out.reduce((a, i) => a + i.buf.byteLength, 0);
      if (late) post({ t: 'sendskipped', ms: behind, max: late });
    }
  }
  flush();
}
function flush() {
  while (open && out.length && sent - acked < flight) {
    const i = out.shift();
    outBytes -= i.buf.byteLength; sent += i.buf.byteLength;
    flying.push([i.t, sent]);
    ws.send(i.buf);
  }
}
// at: when it arrived there, by the host's clock (null from an older host).
function onAck(total, at) {
  acked = Math.max(acked, Math.min(total, sent));
  let last = null;
  while (flying.length && flying[0][1] <= acked) last = flying.shift();
  if (last) { way = at == null ? 0 : onWay(at - last[0]); heard = now(); trip = Math.max(0, heard - last[0] - way); }
  const t = now();
  marks.push([t, acked]);
  while (marks.length > 2 && t - marks[0][0] > 1000) marks.shift();
  const dt = t - marks[0][0];
  if (dt > 200) {
    const rate = (acked - marks[0][1]) / dt * 1000;
    if (rate > flight) flight = Math.min(rate, MAX_FLIGHT);
    else if (sent - acked > flight / 2) flight = Math.max(MIN_FLIGHT, flight - (flight - rate) / 16);
  }
  flush();
}

// ---- sending a camera or screen ----
const casts = new Map(); // kind -> Cast
let shares = 1;

// The first of these that this PC can encode. Constant sharpness first:
// the encoder then uses as many bits as the picture needs.
async function pickEncoder(w, h, fps, preset) {
  const base = { width: w, height: h, framerate: fps, latencyMode: 'realtime' };
  if (preset) {
    // The bandwidth-saving layers have independent bitrate targets. Let
    // WebCodecs resize during conversion instead of copying pixels via JS.
    for (const codec of [{ codec: 'avc1.4d401f', avc: { format: 'annexb' } }, { codec: 'vp09.00.31.08' }]) {
      const cfg = { ...base, ...codec, bitrateMode: 'variable', bitrate: preset.bitrate };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { cfg, name: '' }; } catch { /* next */ }
    }
    return null;
  }
  if (small) {
    const cfg = { ...base, codec: 'avc1.640034', avc: { format: 'annexb' }, bitrateMode: 'variable', bitrate: Math.round(clamp(w * h * fps * 0.24, 4e6, 15e6)) };
    try { return (await VideoEncoder.isConfigSupported(cfg)).supported ? { cfg, name: '' } : null; } catch { return null; }
  }
  const q = { bitrateMode: 'quantizer' };
  const vbr = { bitrateMode: 'variable', bitrate: Math.round(clamp(w * h * fps * 0.25, 8e6, 200e6)) };
  const avc = { codec: 'avc1.640034', avc: { format: 'annexb' } };
  const tries = [];
  for (const hw of ['prefer-hardware', 'no-preference']) {
    const sizes = w <= 4096 && h <= 4096 ? [[avc, 'avc']] : [];
    if (hw === 'prefer-hardware') sizes.push([{ codec: 'av01.0.16M.08' }, 'av1']);
    else sizes.push([{ codec: 'vp09.00.61.08' }, 'vp9']);
    for (const [c, name] of sizes) {
      tries.push([{ ...base, ...c, ...q, hardwareAcceleration: hw }, name]);
      tries.push([{ ...base, ...c, ...vbr, hardwareAcceleration: hw }, '']);
    }
  }
  for (const [cfg, name] of tries) {
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { cfg, name }; } catch { /* next */ }
  }
  return null;
}

class Cast {
  constructor(kind, fps, quality = 0, source = null) {
    this.quality = quality; this.source = source; this.active = true;
    this.variants = new Map();
    this.id = outputId(kind, quality);
    this.kind = kind; this.fps = fps; this.share = shares = (shares + 1) % 65536;
    this.last = null; this.slot = 0; this.n = 0; this.turn = 0;
    this.wantKey = true; this.keyAt = 0; this.keys = 0;
    this.encs = []; this.w = this.h = 0; this.busy = false; this.dead = false;
    this.skips = []; this.st = { frames: 0, bytes: 0, fresh: 0 };
    this.once = small && kind === CAMERA; // no picture is sent twice: that is work a phone can do without
    this.rot = 0; this.worse = 0; this.worseAt = 0; this.calm = 0; this.pressed = -1e9;
  }
  // The original owns the capture and retains just the latest frame even
  // while idle, so watching a static window can start immediately.
  sync() {
    const wanted = new Set(audience ? audience[whatFor(this.kind)].filter((v) => !v.paused).map((v) => v.quality) : [0]);
    if (this.active !== wanted.has(0)) {
      this.active = wanted.has(0);
      this.reset();
      this.slot = 0;
      discardOutput(this.id);
      if (this.active && this.last) this.sample(now());
    }
    for (const q of [1, 2]) {
      const layer = this.variants.get(q);
      const fps = Math.min(this.fps || Infinity, LAYERS[q].fps);
      if (layer && (!wanted.has(q) || layer.fps !== fps)) layer.stop();
      if (wanted.has(q) && !this.variants.has(q)) {
        const alt = new Cast(this.kind, fps, q, this);
        this.variants.set(q, alt);
        if (this.last) alt.sample(now());
      }
    }
  }
  // A picture from the camera or screen. Which ones are used is decided by
  // an even beat at the chosen rate; pictures in between are left out.
  // "source" (fps 0) takes every picture as it comes.
  feed(f) {
    if (this.dead || offset == null) return f.close();
    if (this.last) this.last.close();
    this.last = f; this.st.fresh++;
    const t = now();
    if (this.active) this.sample(t);
    for (const c of this.variants.values()) c.sample(t);
  }
  sample(t) {
    const step = 1000 / (this.fps || 240);
    if (this.quality) {
      if (t < this.slot - 2) return;
      this.encode(t);
      this.slot = !this.slot || t - this.slot > step ? t + step : this.slot + step;
      return;
    }
    if (!this.fps) { this.slot = t; this.encode(t); return; }
    if (!this.slot || t - this.slot > (this.once ? step / 2 : 1000)) this.slot = t;
    if (t >= this.slot - step / 2) { this.encode(this.slot); this.slot += step; }
  }
  // A still screen gives no new pictures: the last one is sent again, which
  // costs next to nothing and keeps the rate exact.
  tick(t) {
    if (!this.last || this.dead) return;
    for (const c of this.variants.values()) {
      // A still screen only needs occasional refreshes on a reduced layer.
      if (c.wantKey || t - c.slot >= 900) c.sample(t);
    }
    if (!this.active || this.once) return;
    if (!this.slot) { this.sample(t); return; }
    const step = 1000 / (this.fps || 10);
    for (let i = 0; i < 4 && t > this.slot + step * (this.fps ? 1.2 : 1); i++) {
      if (!this.fps) this.slot = t;
      this.encode(this.slot); this.slot += this.fps ? step : 0;
    }
    if (t - this.slot > 1000) this.slot = t;
  }
  // Live: how sharp the next picture may be. Returns false to leave it out.
  adapt(t) {
    if (late) { this.worse = 0; return true; }
    const l = lag(), slow = l > 120 || t - this.pressed < 300;
    if (slow) {
      this.calm = t;
      if (t - this.worseAt > 250) { this.worseAt = t; this.worse = Math.min(1, this.worse + (l > 300 ? 0.3 : 0.12)); }
    } else if (this.worse && t - this.calm > 1500 && t - this.worseAt > 500) { this.worseAt = t; this.worse = Math.max(0, this.worse - 0.04); }
    return l < 250;
  }
  options() {
    const n = this.pick.name;
    return n ? { [n]: { quantizer: Math.round(QP[n] + (QP_MAX[n] - QP[n]) * this.worse) } } : {};
  }
  async setup(w, h, rot) {
    this.busy = true;
    const fps = this.fps || 60, gen = this.share;
    const pick = await pickEncoder(w, h, fps, LAYERS[this.quality]);
    if (this.dead || gen !== this.share || !this.active) return;
    this.reset();
    if (!pick) return this.unavailable();
    this.pick = pick; this.w = w; this.h = h; this.rot = rot;
    // One encoder of a graphics chip manages about 1080p at 60. For more,
    // several take turns, each with its own every second, third… picture.
    if (this.area !== w * h) { this.area = w * h; this.lanes = 0; }
    this.lanes = small ? 1 : this.lanes || clamp(Math.ceil(w * h * fps / 130e6), 1, 4);
    try { for (let i = 0; i < this.lanes; i++) this.encs.push(this.encoder(i)); }
    catch { this.busy = false; return this.failed(); }
    this.wantKey = true; this.busy = false;
  }
  encoder(lane) {
    const { cfg } = this.pick, share = this.share;
    const info = { codec: cfg.codec, w: this.w, h: this.h, rot: this.rot || undefined, fps: this.fps, lanes: this.lanes };
    const enc = new VideoEncoder({
      output: (c) => {
        if (share !== this.share || this.dead) return;
        // Optional recent measurements on full pictures. Older viewers
        // ignore these fields and the configured rate stays independent.
        const first = c.type === 'key', inf = first ? new TextEncoder().encode(JSON.stringify({ ...info, ...this.rates })) : new Uint8Array(0);
        const buf = new ArrayBuffer(HEAD + inf.length + c.byteLength), d = new DataView(buf);
        enc.outAt = now();
        // An encoder may leave a picture out without a word. With only a few
        // places, those are cleared by the next one that does come out.
        if (small) while (enc.nums.length && enc.nums[0] <= c.timestamp) enc.nums.shift();
        const num = small ? this.nextOut : enc.nums.shift();
        // Only the first lane's full picture is a place to start from: the
        // other lanes' follow right after it.
        head(d, this.kind, lateFlag() | (this.quality << LAYER_SHIFT) | (first ? LANEKEY | (lane === 0 ? KEY : 0) : 0), lane, num, c.timestamp / 1000, inf.length, share);
        new Uint8Array(buf, HEAD).set(inf);
        c.copyTo(new Uint8Array(buf, HEAD + inf.length));
        this.st.frames++; this.st.bytes += buf.byteLength; this.st.lag = Math.max(this.st.lag || 0, serverNow() - c.timestamp / 1000);
        // An error now and then (a driver restart) must not add up.
        if (++enc.warm === 300) this.fails = 0;
        this.ordered(num, () => push(buf, c.timestamp / 1000, first && lane === 0, this.id));
      },
      error: (e) => {
        if (share !== this.share || this.dead) return;
        post({ t: 'encerror', kind: this.kind, message: String(e && e.message) });
        this.failed();
      },
    });
    enc.nums = []; enc.warm = 0;
    enc.configure(cfg);
    return enc;
  }
  unavailable() {
    if (this.quality) tell({ t: 'unavailable', kind: this.kind, quality: this.quality });
    else post({ t: 'noencoder', kind: this.kind });
    this.stop();
  }
  failed() {
    this.fails = (this.fails || 0) + 1;
    if (this.fails > 5) return this.unavailable();
    this.reset(); // set up again by the next picture
  }
  // Encoders finish in their own time; frames leave in order.
  ordered(num, fn) {
    this.done.set(num, fn);
    while (this.done.has(this.nextOut)) { const f = this.done.get(this.nextOut); this.done.delete(this.nextOut++); f(); }
  }
  reset() {
    this.busy = false;
    for (const e of this.encs) { try { e.close(); } catch { /* already closed */ } }
    this.encs = []; this.w = this.h = 0; this.n = 0; this.turn = 0; this.keys = 0;
    this.nextOut = 0; this.done = new Map();
    this.share = shares = (shares + 1) % 65536;
    this.wantKey = true; this.shaped = 0;
  }
  encode(t) {
    const src = (this.source || this).last;
    if (!src || this.busy || !open || !this.active) return;
    // Sent the way the sensor sees it; the viewers turn it.
    const rot = src.rotation || 0, side = rot % 180 !== 0;
    let w = (side ? src.displayHeight : src.displayWidth) & ~1, h = (side ? src.displayWidth : src.displayHeight) & ~1;
    const preset = LAYERS[this.quality];
    if (preset) {
      const scale = Math.min(1, preset.w / Math.max(w, h), preset.h / Math.min(w, h));
      w = Math.max(2, Math.round(w * scale / 2) * 2);
      h = Math.max(2, Math.round(h * scale / 2) * 2);
    }
    if (w !== this.w || h !== this.h || rot !== this.rot) {
      if (w > 15 && h > 15) this.setup(w, h, rot);
      else if (preset) this.unavailable();
      return;
    }
    if (!this.adapt(t)) return;
    this.shape();
    if (!this.encs.length) return;
    // A full picture is large; live ones come less often, so they hold up less.
    if (this.wantKey || t - this.keyAt > (late ? KEY_EVERY : 5000)) {
      // Every lane starts again, beginning with the first.
      if (this.turn === 0 && !this.keys) { this.keys = this.lanes; this.keyAt = t; this.wantKey = false; }
    }
    const enc = this.encs[this.turn];
    // An encoder takes a moment to start. Pictures waiting for it would make
    // the whole share late, so the first ones are left out.
    if (enc.nums.length) {
      // If nothing comes out any more, the encoder is started again. (Time
      // without pictures, as on a locked phone, does not count.)
      if (t - enc.tried > 500) enc.outAt = now();
      if (now() - enc.outAt > STUCK) return this.failed();
    }
    enc.tried = t;
    if (enc.warm < 2 && enc.nums.length > 1) return;
    if (small && enc.nums.length >= HELD) {
      this.skips.push(t);
      while (this.skips.length && t - this.skips[0] > 3000) this.skips.shift();
      if (this.skips.length > 15) { this.skips = []; post({ t: 'tooslow', kind: this.kind }); }
      return;
    }
    if (enc.encodeQueueSize > 5) {
      // This PC cannot encode this many pictures. More encoders at once
      // may help; otherwise the person is told.
      this.skips.push(t);
      while (this.skips.length && t - this.skips[0] > 3000) this.skips.shift();
      if (this.skips.length > 15) {
        this.skips = [];
        if (this.quality) this.unavailable();
        else if (this.lanes < 4) { this.lanes++; this.reset(); } else post({ t: 'tooslow', kind: this.kind });
      }
      return;
    }
    const keyFrame = this.keys > 0;
    if (keyFrame) this.keys--;
    const f = new VideoFrame(src, { timestamp: Math.round((t + offset) * 1000), ...(rot ? { rotation: 360 - rot } : null) });
    if (!enc.nums.length) enc.outAt = now();
    enc.nums.push(small ? f.timestamp : this.n++);
    try { enc.encode(f, { keyFrame, ...this.options() }); } catch { return this.failed(); } finally { f.close(); }
    this.turn = (this.turn + 1) % this.lanes;
  }
  // Encoders that only take a bit rate are told a lower one instead.
  shape() {
    const { cfg, name } = this.pick;
    if (name || Math.abs(this.worse - (this.shaped || 0)) < 0.2 && (this.worse || !this.shaped)) return;
    this.shaped = this.worse;
    try { for (const e of this.encs) e.configure({ ...cfg, bitrate: Math.round(cfg.bitrate * (1 - 0.95 * this.worse)) }); this.wantKey = true; } catch { this.reset(); }
  }
  stop() {
    this.dead = true;
    for (const c of this.variants.values()) c.stop();
    if (this.source) this.source.variants.delete(this.quality);
    discardOutput(this.id);
    this.reset();
    if (this.last) { this.last.close(); this.last = null; }
    if (this.reader) this.reader.cancel().catch(() => {});
    if (casts.get(this.kind) === this) casts.delete(this.kind);
  }
  async read(stream) {
    this.reader = stream.getReader();
    for (;;) {
      const { done, value } = await this.reader.read().catch(() => ({ done: true }));
      if (done) return;
      if (this.dead) { value.close(); return; }
      this.feed(value);
    }
  }
}
function head(d, kind, flags, lane, num, at, infoLen, share) {
  d.setUint8(0, FRAME); d.setUint8(1, kind); d.setUint8(2, flags); d.setUint8(3, lane);
  d.setUint32(8, num, true); d.setFloat64(12, at, true); d.setUint16(20, infoLen, true); d.setUint16(22, share, true);
}

// ---- sending the shared sound ----
let sound = null, pcm = null;
function startSound(stream, bitrate) {
  stopSound();
  const me = sound = { reader: stream.getReader(), enc: null, num: 0, share: shares = (shares + 1) % 65536, base: null };
  const kind = voice ? VOICE : SOUND;
  const info = new TextEncoder().encode(JSON.stringify({ codec: 'opus', rate: 48000, ch: voice ? 1 : 2 }));
  me.enc = new AudioEncoder({
    output: (c) => {
      const buf = new ArrayBuffer(HEAD + info.length + c.byteLength), d = new DataView(buf), at = c.timestamp / 1000;
      head(d, kind, KEY | (voice ? 0 : lateFlag()), 0, me.num++, at, info.length, me.share);
      new Uint8Array(buf, HEAD).set(info);
      c.copyTo(new Uint8Array(buf, HEAD + info.length));
      if (!voice) { if (sound === me && soundWanted()) push(buf, at, false, SOUND); }
      else if (open && to.length && ws.bufferedAmount < 16384) {
        ws.send(buf);
        voiceBytes += c.byteLength; // one Opus upload, however many listeners
      }
    },
    error: () => {},
  });
  let rate = 0;
  (async () => {
    for (;;) {
      const { done, value: a } = await me.reader.read().catch(() => ({ done: true }));
      if (done) return;
      if (me !== sound || offset == null || me.enc.state === 'closed' || (!voice && !soundWanted())) { a.close(); if (me !== sound) return; continue; }
      if (a.sampleRate !== rate) {
        rate = a.sampleRate;
        me.enc.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: voice ? 1 : a.numberOfChannels, bitrate: bitrate || 192000 });
      }
      // The sound card's own spacing, moved onto the server's clock once.
      const t = serverNow() * 1000;
      if (me.base == null || Math.abs(a.timestamp + me.base - t) > 150000) me.base = t - a.timestamp;
      const size = a.allocationSize({ planeIndex: 0, format: 'f32-planar' }) / 4, chans = voice ? 1 : a.numberOfChannels, all = new Float32Array(size * chans);
      for (let i = 0; i < chans; i++) a.copyTo(all.subarray(i * size, (i + 1) * size), { planeIndex: i, format: 'f32-planar' });
      me.enc.encode(new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: a.numberOfFrames, numberOfChannels: chans, timestamp: Math.round(a.timestamp + me.base), data: all }));
      a.close();
    }
  })();
}
function stopSound() {
  if (!voice) discardOutput(SOUND);
  if (!sound) return;
  const s = sound; sound = null;
  s.reader.cancel().catch(() => {});
  try { s.enc.close(); } catch { /* already closed */ }
}

// ---- receiving ----
const shows = new Map(); // "uid|cam" or "uid|screen" -> Show
let got = 0;
function onBinary(buf) {
  const d = new DataView(buf);
  if (d.getUint8(0) === ACK) return onAck(d.getFloat64(1, true), d.byteLength >= 17 ? d.getFloat64(9, true) : null);
  if (d.getUint8(0) !== FRAME || buf.byteLength < HEAD) return;
  got += buf.byteLength;
  const a = new ArrayBuffer(9), ad = new DataView(a);
  ad.setUint8(0, ACK); ad.setFloat64(1, got, true);
  ws.send(a);
  if (voice) return onVoice(d, buf);
  if (offset == null) return;
  const kind = d.getUint8(1), uid = d.getUint32(4, true), what = kind === CAMERA ? 'cam' : 'screen';
  // ACK in-flight frames above, but never decode a deselected picture or
  // its shared sound, even when connected to a host without filtering.
  const k = uid + '|' + what;
  if (!watch[what].includes(uid)) return;
  if (kind !== SOUND && (!viewing(k) || ((d.getUint8(2) >> LAYER_SHIFT) & 3) !== qualityOf(k))) return;
  let s = shows.get(k);
  if (!s) shows.set(k, s = new Show(uid, kind === CAMERA ? CAMERA : SCREEN));
  const il = d.getUint16(20, true);
  const item = { kind, flags: d.getUint8(2), lane: d.getUint8(3), num: d.getUint32(8, true), at: d.getFloat64(12, true), share: d.getUint16(22, true),
    info: il ? JSON.parse(new TextDecoder().decode(new Uint8Array(buf, HEAD, il))) : null, data: new Uint8Array(buf, HEAD + il), size: buf.byteLength };
  if (kind === SOUND) s.hearFrame(item); else s.take(item);
}

const voices = new Map(); // uid -> decoder
let voiceBytes = 0;
const voiceIn = new Map();
// Measure encoded audio here, before decoding. The relay may skip late
// frames, so sequence gaps are missing audio, not WebRTC packet loss.
function countVoice(uid, d, bytes) {
  const arrival = now(), at = d.getFloat64(12, true);
  const share = d.getUint16(22, true), num = d.getUint32(8, true);
  let s = voiceIn.get(uid);
  if (!s) {
    s = { bytes: 0, gaps: null, jitter: null };
    voiceIn.set(uid, s);
  }
  const step = (num - s.num) >>> 0; // also handles wraparound
  if (share === s.share && step > 0 && step < 1000 && arrival - s.arrival < 2000 && at > s.at && at - s.at < 2000) {
    s.gaps = (s.gaps ?? 0) + step - 1;
    // Smoothed variation in transit time, in ms. Clock offsets cancel.
    const variation = Math.abs((arrival - s.arrival) - (at - s.at));
    const prev = s.jitter ?? 0;
    s.jitter = prev + (variation - prev) / 16;
  } else {
    s.jitter = null;
  }
  s.bytes += bytes;
  s.share = share; s.num = num; s.arrival = arrival; s.at = at;
}
function onVoice(d, buf) {
  const uid = d.getUint32(4, true);
  const data = new Uint8Array(buf, HEAD + d.getUint16(20, true));
  countVoice(uid, d, data.byteLength);
  let dec = voices.get(uid);
  if (!dec || dec.state === 'closed') {
    dec = new AudioDecoder({
      output: (a) => {
        const x = new Float32Array(a.numberOfFrames);
        a.copyTo(x, { planeIndex: 0, format: 'f32-planar' });
        post({ t: 'voice', uid, x, rate: a.sampleRate }, [x.buffer]);
        a.close();
      },
      error: () => voices.delete(uid),
    });
    dec.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1 });
    voices.set(uid, dec);
  }
  dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: d.getFloat64(12, true) * 1000, data }));
}

// Start the clock at subscription, including when the first video packet
// never arrives. Audio on the same share must not conceal a frozen picture.
const progress = new Map();
function trackViews() {
  const wanted = new Set();
  for (const what of ['cam', 'screen']) for (const uid of watch[what]) {
    const k = uid + '|' + what;
    wanted.add(k);
    const mode = viewing(k) ? qualityOf(k) : 3;
    const prior = progress.get(k);
    if (prior?.mode !== mode) {
      const s = shows.get(k);
      if (s) {
        s.resetVideo();
        // Switching video is not a time jump for the shared audio. Keep
        // queued sound and its playout clock when the new key frame arrives.
        s.share = -1;
      }
      progress.set(k, { uid, kind: what === 'cam' ? CAMERA : SCREEN, mode,
        since: now(), attempts: 0, pendingResume: prior?.attempts || prior?.pendingResume,
        refreshes: prior?.refreshes || 0 });
    }
  }
  for (const k of progress.keys()) if (!wanted.has(k)) progress.delete(k);
}
function refreshPicture(k, t) {
  const p = progress.get(k);
  if (!p || !viewing(k) || !open || stopped || t - (p.lastTry ?? -Infinity) < 5000) return;
  p.since = p.lastTry = t;
  p.attempts++; p.refreshes++;
  post({ t: 'recovering', uid: p.uid, kind: p.kind });
  const s = shows.get(k);
  if (s) {
    s.resetVideo();
    s.drawing = 0;
    if (s.writer) { s.writer.abort().catch(() => {}); s.writer = null; }
    // Rebind the output as well, in case the player stopped accepting frames.
    post({ t: 'show', uid: p.uid, kind: p.kind });
  }
  tell({ t: 'refresh', user: p.uid, kind: p.kind });
}
function checkPictures(t) {
  if (!open || !view || !visible || stopped) return;
  for (const [k, p] of progress) {
    if (t - p.since >= Math.min(30000, 5000 * 2 ** p.attempts)) refreshPicture(k, t);
  }
}

class Show {
  constructor(uid, kind) {
    this.uid = uid; this.kind = kind;
    this.k = uid + '|' + (kind === CAMERA ? 'cam' : 'screen');
    this.store = []; this.pics = []; this.decs = []; this.share = -1; this.next = -1; this.wait = true;
    this.delay = 0; this.late = []; this.cushion = 150; this.stall = -1e9; this.lastTick = now();
    this.writer = null; this.writing = 0; this.info = null; this.max = 10000;
    this.drawing = 0; // pictures the page has not drawn yet
    this.ears = []; this.adec = null; this.ashare = -1;
    this.st = { shown: 0, bytes: 0, stalls: 0 };
    post({ t: 'show', uid, kind });
  }
  // How late frames arrive, over the last 8 seconds, decides how far
  // behind the picture plays.
  arrived(at) {
    const l = serverNow() - at, t = now();
    while (this.late.length && this.late[this.late.length - 1][1] <= l) this.late.pop();
    this.late.push([t, l]);
    while (this.late[0][0] < t - (this.max ? 8000 : 2500)) this.late.shift();
    if (!this.delay) this.delay = l + (this.max ? 100 : 30);
    // The first pictures of a share are late (encoders starting up): settle
    // on what the later ones need.
    if (this.begun && t - this.begun > 1000) {
      this.begun = 0; this.stall = -1e9; this.cushion = 150;
      this.late = this.late.filter((x) => x[0] > t - 500);
      this.delay = Math.min(this.delay, this.late[0][1] + 100);
    }
    // Too late to be played in time: the picture stood still. Wait until
    // some are stored, more so when this happens often.
    if (l > this.delay + 5) {
      this.cushion = !this.max ? 30 : t - this.stall < 20000 ? Math.min(2000, this.cushion * 1.6) : Math.max(150, this.cushion / 2);
      if (t - this.stall > 1000) this.st.stalls++;
      this.stall = t;
      this.delay = l + this.cushion;
    }
  }
  take(i) {
    this.st.bytes += i.size;
    const isKey = !!(i.flags & KEY);
    if (i.share !== this.share || i.num !== this.next) {
      // A new share, or a jump forward: only a full picture can follow.
      if (!isKey) { this.wait = true; return; }
      this.begun = now();
      if (this.share !== -1) {
        this.store = [];
        for (const p of this.pics) p.close();
        this.pics = [];
        this.ears = this.ears.filter((e) => e.at >= i.at);
        this.late = []; this.delay = serverNow() - i.at + 150;
      }
      this.share = i.share; this.wait = false;
      this.dropDecoders();
    }
    if (this.wait) return;
    this.next = i.num + 1; this.max = limitOf(i.flags);
    this.arrived(i.at);
    if (i.info) { this.info = i.info; this.infoAt = now(); }
    this.store.push(i);
  }
  resetVideo() {
    this.dropDecoders();
    this.store = []; this.wait = true; this.next = -1; this.info = this.size = null;
    this.st.shown = this.st.bytes = 0; this.st.delay = undefined;
  }
  dropDecoders() {
    this.gen = (this.gen || 0) + 1;
    for (const d of this.decs) if (d) { try { d.close(); } catch { /* already closed */ } }
    this.decs = [];
    for (const p of this.pics) p.close();
    this.pics = [];
  }
  decoder(lane, info) {
    const gen = this.gen;
    const d = new VideoDecoder({
      output: (f) => {
        if (gen !== this.gen) return f.close();
        // With several lanes they do not come out in order.
        let i = this.pics.length;
        while (i && this.pics[i - 1].timestamp > f.timestamp) i--;
        this.pics.splice(i, 0, f);
      },
      error: (e) => {
        if (gen !== this.gen) return;
        post({ t: 'decerror', uid: this.uid, kind: this.kind, soft: !!this.soft, message: String(e && e.message) });
        // Again: this graphics chip cannot do it, the processor can.
        this.errors = (this.errors || 0) + 1;
        if (this.errors > 1) this.soft = true;
        this.next = -1; this.wait = true; // goes on at the next full picture
        this.dropDecoders();
      },
    });
    const cfg = { codec: info.codec, codedWidth: info.w, codedHeight: info.h, optimizeForLatency: true };
    if (this.soft) cfg.hardwareAcceleration = 'prefer-software';
    d.configure(cfg);
    return d;
  }
  hearFrame(i) {
    if (!i.info) return;
    if (i.share !== this.ashare) {
      this.ashare = i.share; this.ears = [];
      if (this.adec) { try { this.adec.close(); } catch { /* already closed */ } }
      this.adec = null;
    }
    this.arrived(i.at);
    this.ears.push(i);
  }
  tick(t) {
    const dt = t - this.lastTick; this.lastTick = t;
    if (!this.delay) return;
    // Gently towards what is needed: at most 4 % slower, or 2 % faster. After
    // a bad stretch the way back is long, so then it plays clearly faster; with
    // sound not as much, since that also raises its pitch.
    const need = (this.late.length ? this.late[0][1] : 0) + (this.max ? Math.max(40, this.cushion / 2) : 15);
    // Live: what one hiccup added must not stay.
    if (!this.max && this.delay - need > 600) this.delay = need;
    if (need > this.delay) this.delay += Math.min(need - this.delay, dt * 0.04);
    else if (need < this.delay - (this.max ? 30 : 10)) this.delay -= Math.min(this.delay - need, dt * (!this.max ? (this.adec ? 0.1 : 0.3) : this.delay - need < 1000 ? 0.02 : this.ears.length ? 0.1 : 0.25));
    const clock = serverNow() - this.delay;
    const step = 1000 / ((this.info && this.info.fps) || 60);
    // Decoded a little ahead; decoders only hold a few pictures.
    const ahead = Math.min(150, step * 6);
    // This PC cannot decode as fast as the pictures come: the same rule as
    // for a slow connection.
    const behind = !this.max ? LIVE_JUMP : small ? 3000 : this.max;
    if (this.store.length && this.store[0].at < clock - behind) {
      let k = this.store.length - 1;
      while (k > 0 && !(this.store[k].flags & KEY)) k--;
      if (k > 0) { this.store.splice(0, k); this.dropDecoders(); if (this.max) post({ t: 'slowdecode', uid: this.uid, kind: this.kind, max: behind }); }
    }
    const busy = () => this.decs.reduce((n, d) => n + (d && d.state === 'configured' ? d.decodeQueueSize : 0), 0) >= (small ? 6 : 12);
    while (this.store.length && this.store[0].at <= clock + ahead && this.pics.length < (small ? 4 : 10) && !busy()) {
      const i = this.store.shift();
      if (i.info) {
        const d = this.decs[i.lane];
        if (!d || d.state === 'closed') this.decs[i.lane] = this.decoder(i.lane, i.info);
      }
      const d = this.decs[i.lane];
      if (!d || d.state !== 'configured') continue;
      d.decode(new EncodedVideoChunk({ type: i.flags & LANEKEY ? 'key' : 'delta', timestamp: Math.round(i.at * 1000), data: i.data }));
    }
    while (this.pics.length && this.pics[0].timestamp / 1000 <= clock + 2) this.show(this.pics.shift());
    while (this.ears.length && this.ears[0].at <= clock + 200) this.play(this.ears.shift());
  }
  show(f) {
    if (small && !direct && this.drawing > 1) return f.close(); // the page is behind: this one is left out
    if (direct && (!this.writer || this.writing >= 4)) return f.close();
    const rot = (this.info && this.info.rot) || 0;
    if (rot && CAN_TURN && !f.rotation) { const g = new VideoFrame(f, { rotation: rot }); f.close(); f = g; }
    const turn = CAN_TURN ? 0 : rot; // left for the page to do
    this.size = turn % 180 ? [f.displayHeight, f.displayWidth] : [f.displayWidth, f.displayHeight];
    this.st.delay = serverNow() - f.timestamp / 1000;
    if (!direct) {
      this.drawing++;
      post({ t: 'pic', uid: this.uid, kind: this.kind, turn, frame: f }, [f]);
      this.delivered();
      return;
    }
    const writer = this.writer;
    this.writing++;
    writer.write(f).then(() => {
      if (this.writer === writer) this.delivered();
    }, () => { try { f.close(); } catch { /* taken over */ } }).finally(() => {
      if (this.writer === writer) this.writing--;
    });
  }
  delivered() {
    this.st.shown++;
    const p = progress.get(this.k);
    if (!p) return;
    p.since = now();
    if (p.attempts || p.pendingResume) {
      p.attempts = 0; p.pendingResume = false;
      post({ t: 'resumed', uid: this.uid, kind: this.kind });
    }
  }
  play(i) {
    if (!this.adec) {
      const gen = this.ashare;
      // The decoder counts its time on from the first piece, whatever is
      // left out after that, so each piece's own time is kept here.
      const ats = this.ats = [];
      this.adec = new AudioDecoder({
        output: (a) => {
          const own = ats.length ? ats.shift() : a.timestamp / 1000;
          if (gen === this.ashare) {
            const n = a.numberOfFrames, ch = [];
            for (let c = 0; c < a.numberOfChannels; c++) { const x = new Float32Array(n); a.copyTo(x, { planeIndex: c, format: 'f32-planar' }); ch.push(x); }
            // When it should be heard, on the clock page and worker share.
            const at = own + this.delay - offset + performance.timeOrigin;
            post({ t: 'sound', uid: this.uid, ch, rate: a.sampleRate, at }, ch.map((x) => x.buffer));
          }
          a.close();
        },
        error: () => { this.adec = null; },
      });
      this.adec.configure({ codec: 'opus', sampleRate: i.info.rate, numberOfChannels: i.info.ch });
    }
    this.ats.push(i.at);
    this.adec.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i.at * 1000), data: i.data }));
  }
  stop() {
    this.gen = (this.gen || 0) + 1; this.ashare = -2;
    for (const d of [...this.decs, this.adec]) if (d) { try { d.close(); } catch { /* already closed */ } }
    for (const p of this.pics) p.close();
    if (this.writer) { this.writer.close().catch(() => {}); this.writer = null; }
    this.decs = []; this.pics = []; this.store = []; this.ears = [];
  }
}

setInterval(() => {
  const t = now();
  for (const c of casts.values()) c.tick(t);
  if (offset != null) for (const s of shows.values()) { try { s.tick(t); } catch { /* bad data from this one person */ } }
}, 4);

// Once a second, for the call stats and the "too slow" notes.
let lastStats = now();
setInterval(() => {
  const t = now(), secs = (t - lastStats) / 1000; lastStats = t;
  if (secs <= 0) return;
  if (voice) {
    const receiving = {};
    for (const [uid, s] of voiceIn) {
      if (!s.bytes) { voiceIn.delete(uid); continue; }
      receiving[uid] = { bps: s.bytes * 8 / secs, gaps: s.gaps, jitter: s.jitter };
      s.bytes = 0; s.gaps = null;
    }
    post({ t: 'voiceStats', receiving, sending: voiceBytes ? voiceBytes * 8 / secs : null,
      rtt: open && clocks.length ? clocks[clocks.length - 1].rtt : null });
    voiceBytes = 0;
    return;
  }
  checkPictures(t);
  const sending = {}, showing = {};
  for (const c of casts.values()) {
    const streams = [c, ...c.variants.values()];
    const active = streams.filter(x => x.active).sort((a, b) => a.quality - b.quality);
    const main = active[0] || c, side = main.rot % 180 !== 0, fresh = c.st.fresh / secs;
    sending[c.kind] = { w: side ? main.h : main.w, h: side ? main.w : main.h, worse: main.worse,
      quality: main.quality, idle: !active.length, fps: active.length ? main.st.frames / secs : 0, fresh,
      bps: active.reduce((sum, x) => sum + x.st.bytes, 0) * 8 / secs, want: main.fps, lanes: main.lanes,
      codec: main.pick?.cfg.codec, hw: main.pick?.cfg.hardwareAcceleration, lag: main.st.lag };
    for (const x of streams) {
      x.rates = { captured: Math.round(fresh * 10) / 10, encoded: Math.round(x.st.frames / secs * 10) / 10 };
      x.st = { frames: 0, bytes: 0, fresh: 0 };
    }
  }
  for (const [k, s] of shows) {
    const info = s.info || {};
    const recent = (v) => t - s.infoAt < 8000 && Number.isFinite(v) && v >= 0 ? v : null;
    showing[k] = { w: s.size && s.size[0], h: s.size && s.size[1], fps: s.st.shown / secs, bps: s.st.bytes * 8 / secs,
      want: info.fps, captured: recent(info.captured), encoded: recent(info.encoded), codec: info.codec,
      delay: s.st.shown ? s.st.delay : null, stalls: s.st.stalls };
    s.st = { shown: 0, bytes: 0, stalls: s.st.stalls, delay: s.st.delay };
  }
  const refreshes = {};
  for (const [k, p] of progress) refreshes[k] = p.refreshes;
  post({ t: 'stats', sending, showing, refreshes,
    behind: open ? Math.max(0, lag(), out.length && offset != null ? serverNow() - out[0].at : 0) : null,
    rtt: open && clocks.length ? clocks[clocks.length - 1].rtt : null });
}, 1000);

self.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'open') { url = m.url; key = m.key; direct = m.direct && CAN_TURN; small = !!m.small; voice = !!m.voice; connect(); }
  else if (m.t === 'late') {
    late = m.ms;
    // Live from now on: what still waits here is old already.
    if (!late && out.length) {
      out.length = 0; outBytes = 0;
      for (const c of casts.values()) for (const x of [c, ...c.variants.values()]) x.wantKey = true;
    }
  }
  else if (m.t === 'to') {
    to = m.users;
    for (const uid of voiceIn.keys()) if (!to.includes(uid)) voiceIn.delete(uid);
    if (!to.length) voiceBytes = 0;
    tell({ t: 'to', users: to });
  }
  else if (m.t === 'send') {
    const old = casts.get(m.kind);
    if (old) old.stop();
    const c = new Cast(m.kind, m.fps);
    casts.set(m.kind, c);
    c.sync();
    if (m.readable) c.read(m.readable);
  } else if (m.t === 'fps') { const c = casts.get(m.kind); if (c && c.fps !== m.fps) { c.fps = m.fps; c.lanes = 0; c.reset(); c.sync(); } }
  else if (m.t === 'frame') {
    // The page waits for this answer before it makes the next one.
    try { const c = casts.get(m.kind); if (c) c.feed(m.frame); else m.frame.close(); } finally { post({ t: 'took', kind: m.kind }); }
  }
  else if (m.t === 'drawn') { const s = shows.get(m.k); if (s && s.drawing) s.drawing--; }
  else if (m.t === 'unsend') { const c = casts.get(m.kind); if (c) c.stop(); }
  else if (m.t === 'sendsound') {
    if (m.readable) return startSound(m.readable, m.bitrate);
    // From browsers that can only hand over samples, see 'pcm'.
    let mine;
    const stream = new ReadableStream({ start(c) { mine = { c, n: 0 }; }, cancel() { if (pcm === mine) pcm = null; } });
    startSound(stream, m.bitrate);
    pcm = mine;
  } else if (m.t === 'pcm') {
    if (!pcm) return;
    pcm.c.enqueue(new AudioData({ format: 'f32-planar', sampleRate: m.rate, numberOfFrames: m.x.length, numberOfChannels: 1, timestamp: Math.round(pcm.n / m.rate * 1e6), data: m.x }));
    pcm.n += m.x.length;
  }
  else if (m.t === 'unsendsound') stopSound();
  else if (m.t === 'out') { const s = shows.get(m.k); if (s) { s.writing = 0; s.writer = m.writable.getWriter(); } }
  else if (m.t === 'refresh') refreshPicture(m.k, now());
  else if (m.t === 'unshow') { const s = shows.get(m.k); if (s) { s.stop(); shows.delete(m.k); } }
  else if (m.t === 'view') {
    if (m.watch) watch = m.watch;
    choices = m.quality || {};
    const whole = !!m.on && m.visible !== false;
    only = !whole && m.pip && ['cam', 'screen'].some(what => watch[what].some(uid => uid + '|' + what === m.pip)) ? m.pip : null;
    view = whole || !!only;
    visible = m.visible !== false || !!only;
    trackViews();
    checkSupport();
    for (const [k, s] of shows) {
      if (!watch[s.kind === CAMERA ? 'cam' : 'screen'].includes(s.uid)) { s.stop(); shows.delete(k); }
    }
    tell({ t: 'view', on: view, watch: wireWatch() });
  }
  else if (m.t === 'close') {
    stopped = true;
    for (const c of [...casts.values()]) c.stop();
    stopSound();
    for (const s of shows.values()) s.stop();
    if (ws) ws.close();
    setTimeout(() => self.close(), 200);
  }
};
