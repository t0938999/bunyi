


export class Recorder {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.processor = null;
    this.chunks = [];
    this.sampleRate = 44100;
    this.recording = false;
    this.paused = false;
    this.maxSeconds = 60;
    this.onChunk = null;
    this.onLevel = null;
    this.onCap = null;
  }

  async start() {

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();

    if (this.ctx.state === "suspended") { try { await this.ctx.resume(); } catch {} }
    this.sampleRate = this.ctx.sampleRate;
    this.source = this.ctx.createMediaStreamSource(this.stream);
    const bufSize = 4096;
    this.processor = this.ctx.createScriptProcessor(bufSize, 1, 1);
    this.chunks = [];
    this.recording = true;
    this.paused = false;

    this.processor.onaudioprocess = (e) => {
      if (!this.recording || this.paused) return;
      const input = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);
      const total = this.totalSamples();

      if (this.onLevel) {
        let s = 0; for (let i = 0; i < copy.length; i++) s += copy[i] * copy[i];
        this.onLevel(Math.sqrt(s / copy.length));

      }
      if (this.onChunk) this.onChunk(copy, total);
      if (total >= this.maxSeconds * this.sampleRate) {
        this.stop();
        if (this.onCap) this.onCap();
      }
    };
    this.source.connect(this.processor);
    this.processor.connect(this.ctx.destination);
  }

  pause()  { this.paused = true; }
  resume() { this.paused = false; }

  stop() {
    if (!this.recording) return;
    this.recording = false;
    try { this.processor && this.processor.disconnect(); } catch {}
    try { this.source && this.source.disconnect(); } catch {}
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
  }

  totalSamples() { return this.chunks.reduce((a, c) => a + c.length, 0); }
  elapsedSeconds() { return this.totalSamples() / this.sampleRate; }



  getPcm() {
    const total = this.totalSamples();
    const out = new Float32Array(total);
    let off = 0;
    for (const c of this.chunks) { out.set(c, off); off += c.length; }
    return out;
  }
}


export class CompositionPlayer {
  constructor() { this.ctx = null; this.master = null; this.stopAt = 0; this._onEnd = null; }

  async play(events, notes, sampleRate, instrumentId, tempoScale, volume, playNoteFn, onEnd) {
    this.stop();
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = volume;
    this.master.connect(this.ctx.destination);
    const t0 = this.ctx.currentTime + 0.05;
    let end = t0;
    for (let i = 0; i < events.length; i++) {
      const n = notes[i];
      if (!n.pitched || n.midi == null) continue;
      const startSec = (events[i].startSample / sampleRate) / tempoScale;
      const dur = n.durationSec / tempoScale;

      const freq = 440 * Math.pow(2, (n.midi - 69) / 12);

      const g = (n.velocity / 127) * 0.8;

      const noteEnd = playNoteFn(this.ctx, this.master, instrumentId, freq, t0 + startSec, dur, g);
      end = Math.max(end, noteEnd);
    }
    this._onEnd = onEnd;
    this.stopAt = end;
    const ms = Math.max(0, (end - this.ctx.currentTime) * 1000);
    this._timer = setTimeout(() => { this.stop(); onEnd && onEnd(); }, ms + 100);
  }

  stop() {
    if (this._timer) clearTimeout(this._timer);
    if (this.ctx) { try { this.ctx.close(); } catch {} this.ctx = null; }
  }
}


export async function renderComposition(events, notes, sampleRate, instrumentId, playNoteFn, volume = 0.8, tempoScale = 1) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;

  let endSec = 0.1;
  for (let i = 0; i < events.length; i++) {
    const n = notes[i];
    if (!n.pitched || n.midi == null) continue;
    const startSec = (events[i].startSample / sampleRate) / tempoScale;
    endSec = Math.max(endSec, startSec + n.durationSec / tempoScale);

  }
  endSec += 0.5;
  const length = Math.max(1, Math.ceil(endSec * sampleRate));
  const ctx = new Offline(1, length, sampleRate);
  const master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  const t0 = 0.02;
  for (let i = 0; i < events.length; i++) {
    const n = notes[i];
    if (!n.pitched || n.midi == null) continue;
    const startSec = (events[i].startSample / sampleRate) / tempoScale;
    const dur = n.durationSec / tempoScale;

    const freq = 440 * Math.pow(2, (n.midi - 69) / 12);

    const g = (n.velocity / 127) * 0.8;

    playNoteFn(ctx, master, instrumentId, freq, t0 + startSec, dur, g);
  }
  const buffer = await ctx.startRendering();
  const pcm = new Float32Array(buffer.length);
  buffer.copyFromChannel(pcm, 0);
  return { pcm, sampleRate };
}
