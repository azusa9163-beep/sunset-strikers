// Tiny synthesized sound kit: no audio files, everything is WebAudio.
export class SoundKit {
  constructor() { this.ctx = null; this.muted = false; }
  wake() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; } }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }
  tone(freq, dur = 0.12, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(), g = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  noise(dur = 0.25, gain = 0.1, delay = 0, freq = 900) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const len = Math.max(1, (this.ctx.sampleRate * dur) | 0);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const filter = this.ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.frequency.value = freq;
    const g = this.ctx.createGain(); g.gain.value = gain;
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start(t);
  }
  kick(power = 0.5) { this.tone(120 + power * 60, 0.1, 'sine', 0.16, 55); this.noise(0.06, 0.05, 0, 500); }
  pass() { this.tone(180, 0.07, 'triangle', 0.08, 90); }
  tackle() { this.noise(0.14, 0.12, 0, 350); this.tone(90, 0.12, 'sine', 0.12, 50); }
  post() { this.tone(1240, 0.35, 'triangle', 0.1, 1180); }
  whistle(times = 1) { for (let i = 0; i < times; i++) this.tone(2350, 0.22, 'square', 0.045, 2250, i * 0.3); }
  goal() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.13, null, i * 0.11));
    this.noise(1.1, 0.14, 0, 1400); this.noise(0.9, 0.1, 0.15, 900);
  }
  concede() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.1, null, i * 0.14)); this.noise(0.7, 0.07, 0, 800); }
  click() { this.tone(660, 0.06, 'triangle', 0.07); }
}
