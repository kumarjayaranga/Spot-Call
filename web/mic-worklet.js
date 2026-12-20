// Hands the microphone to the page in pieces of 20 ms. Only for browsers
// without MediaStreamTrackProcessor (Firefox, Safari), and only while voice
// goes through the host.
registerProcessor('spot-mic', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(Math.round(sampleRate / 50)); this.n = 0;
  }
  process([input]) {
    const x = input[0];
    for (let i = 0; i < 128; i++) {
      this.buf[this.n++] = x ? x[i] : 0;
      if (this.n === this.buf.length) {
        this.port.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(Math.round(sampleRate / 50)); this.n = 0;
      }
    }
    return true;
  }
});
