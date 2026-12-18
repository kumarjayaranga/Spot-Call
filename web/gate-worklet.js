// Spot noise gate (an AudioWorklet), used when RNNoise cannot run.
/* global AudioWorkletProcessor, registerProcessor, sampleRate */
class SpotGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.env = null;                             // slow level, dB (about 40 ms)
    this.fast = 0;                               // quick level as power (about 10 ms)
    // Kept per slot of 0.1 s; 0 means "not known".
    this.mins = new Float32Array(32);            // quietest slow level, last 3.2 s
    this.tops = new Float32Array(100);           // loudest quick level of slots that may be noise only, last 10 s
    this.at = 0; this.tat = 0; this.known = 0;
    this.cur = 0; this.top = -200; this.seen = 0;
    this.quiet = false;                          // the input is switched off (muted)
    this.open = false; this.hold = 0; this.gain = 0.06;
    this.up = 1 - Math.exp(-1 / (0.004 * sampleRate));    // opens in about 4 ms
    this.down = 1 - Math.exp(-1 / (0.12 * sampleRate));   // closes over about 120 ms
  }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0];
    if (!inp || !inp.length || !out || !out.length) return true;
    const n = inp[0].length;
    let sum = 0;
    for (let c = 0; c < inp.length; c++) { const d = inp[c]; for (let i = 0; i < n; i++) sum += d[i] * d[i]; }
    const pw = sum / (n * inp.length);
    const db = pw > 1e-14 ? 10 * Math.log10(pw) : -140;
    // Background noise: the quietest moment of the last 3 seconds. Speech
    // always has short gaps, so talking does not raise it; a fan that
    // starts up does, within a few seconds.
    let floor = this.cur, peak = 0;
    for (let i = 0; i < this.mins.length; i++) if (this.mins[i] < floor) floor = this.mins[i];
    // A slot well below the floor is from before the noise got louder: out of date.
    for (let i = 0; i < this.tops.length; i++) { const t = this.tops[i]; if (t < peak && t >= floor - 6) peak = t; }
    if (db < -110) {
      // Digital silence: the microphone is muted. That says nothing about
      // the room, so the estimates wait, and the slot it cut short is dropped.
      this.quiet = true;
      this.cur = 0; this.top = -200; this.seen = 0;
      if (this.open) { this.hold -= n; if (this.hold <= 0) this.open = false; }
    } else {
      if (this.quiet || this.env === null) { this.env = floor < 0 ? Math.max(db, floor) : db; this.fast = pw; this.quiet = false; }
      this.env += (db - this.env) * Math.min(1, n / (0.04 * sampleRate));
      this.fast += (pw - this.fast) * Math.min(1, n / (0.01 * sampleRate));
      // The gate goes by this short average, not by single blocks of 3 ms:
      // those jump far too much in low, humming noise.
      const quick = 10 * Math.log10(this.fast + 1e-20);
      if (this.env < this.cur) this.cur = this.env;
      if (quick > this.top) this.top = quick;
      if (this.cur < floor) floor = this.cur;
      this.seen += n;
      if (this.seen >= 0.1 * sampleRate) {
        this.mins[this.at] = this.cur; this.at = (this.at + 1) % this.mins.length;
        // How far the noise itself jumps: only slots that stayed near the
        // floor count, so loud speech is never taken for it.
        this.tops[this.tat] = this.top <= floor + 14 ? this.top : 0; this.tat = (this.tat + 1) % this.tops.length;
        if (this.known < 1000) this.known++;
        this.cur = 0; this.top = -200; this.seen = 0;
      }
      // Opens 8 dB above the noise floor. Uneven noise (a fan, hum) jumps
      // higher than that, so the gate also stays 8 dB above the calmest
      // tenth of a second of the last 10 seconds, up to 14 dB above the
      // floor. In the first second nothing is known yet and all passes.
      let openAt = -62;
      if (this.known >= 10) {
        openAt = floor + 8;
        if (peak < 0) openAt = Math.max(openAt, Math.min(peak + 8, floor + 14));
        openAt = Math.max(-62, Math.min(-30, openAt));
      }
      if (quick > openAt) {
        // The hold grows while the sound lasts: a word gets the full 280 ms, a click much less.
        this.open = true;
        this.hold = Math.min(0.28 * sampleRate, Math.max(this.hold, 0.05 * sampleRate) + 4 * n);
      } else if (this.open && quick < openAt - 4) { this.hold -= n; if (this.hold <= 0) this.open = false; }
    }
    const target = this.open ? 1 : 0.06;         // closed is 24 dB quieter, not silent
    const k = target > this.gain ? this.up : this.down;
    let g = this.gain;
    for (let c = 0; c < out.length; c++) {
      const src = inp[Math.min(c, inp.length - 1)], dst = out[c];
      g = this.gain;
      for (let i = 0; i < n; i++) { g += (target - g) * k; dst[i] = src[i] * g; }
    }
    this.gain = g;
    return true;
  }
}
registerProcessor('spot-gate', SpotGate);
