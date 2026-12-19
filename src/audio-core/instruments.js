

export const INSTRUMENTS = [
  { id: "violin",    name: "Violin",         family: "Strings" },
  { id: "cello",     name: "Cello",          family: "Strings" },
  { id: "aguitar",   name: "Acoustic guitar",family: "Strings" },
  { id: "eguitar",   name: "Electric guitar",family: "Strings" },
  { id: "harp",      name: "Harp",           family: "Strings" },
  { id: "piano",     name: "Grand piano",    family: "Keys" },
  { id: "epiano",    name: "Electric piano", family: "Keys" },
  { id: "flute",     name: "Flute",          family: "Wind" },
  { id: "clarinet",  name: "Clarinet",       family: "Wind" },
  { id: "marimba",   name: "Marimba",        family: "Percussion" },
  { id: "vibraphone",name: "Vibraphone",     family: "Percussion" },
  { id: "synth",     name: "Synthesizer",    family: "Electronic" },
  { id: "ambient",   name: "Ambient synth",  family: "Electronic" },
];

const PATCHES = {
  violin:    { osc: ["sawtooth"], gains: [1],      a: .09, d: .1, s: .8, r: .25, cutoff: 3500, type: "lowpass", vib: 5 },
  cello:     { osc: ["sawtooth"], gains: [1],      a: .12, d: .1, s: .8, r: .3,  cutoff: 2000, type: "lowpass", vib: 4 },
  aguitar:   { osc: ["triangle","sawtooth"], gains: [.8,.3], a: .005, d: .25, s: .25, r: .4, cutoff: 3500, type: "lowpass", pluck: true },
  eguitar:   { osc: ["sawtooth"], gains: [1],      a: .005, d: .2, s: .5, r: .3, cutoff: 2600, type: "lowpass", drive: true },
  harp:      { osc: ["triangle"], gains: [1],      a: .004, d: .5, s: .05, r: .6, cutoff: 5000, type: "lowpass", pluck: true },
  piano:     { osc: ["triangle","sine"], gains: [.7,.5], a: .004, d: .45, s: .2, r: .5, cutoff: 5500, type: "lowpass", pluck: true },
  epiano:    { osc: ["sine","triangle"], gains: [.8,.3], a: .006, d: .5, s: .25, r: .5, cutoff: 4000, type: "lowpass", pluck: true, fm: true },
  flute:     { osc: ["sine"],     gains: [1],      a: .08, d: .1, s: .9, r: .2, cutoff: 6000, type: "lowpass", breath: true },
  clarinet:  { osc: ["square"],   gains: [1],      a: .05, d: .1, s: .85, r: .2, cutoff: 2800, type: "lowpass" },
  marimba:   { osc: ["sine","triangle"], gains: [1,.4], a: .002, d: .3, s: 0, r: .3, cutoff: 7000, type: "lowpass", pluck: true },
  vibraphone:{ osc: ["sine"],     gains: [1],      a: .003, d: .9, s: .15, r: 1.0, cutoff: 6000, type: "lowpass", pluck: true, trem: 5 },
  synth:     { osc: ["sawtooth","square"], gains: [.6,.4], a: .01, d: .15, s: .7, r: .2, cutoff: 3000, type: "lowpass" },
  ambient:   { osc: ["sine","sawtooth"], gains: [.7,.2], a: .5, d: .4, s: .7, r: 1.2, cutoff: 2000, type: "lowpass", pad: true },
};

export function playNote(ctx, dest, id, freq, start, dur, gain = 0.8) {
  const p = PATCHES[id] || PATCHES.piano;
  const now = start;
  const amp = ctx.createGain();
  amp.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = p.type; filter.frequency.value = p.cutoff;
  amp.connect(filter); filter.connect(dest);

  const oscs = [];
  p.osc.forEach((wave, i) => {
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = (p.gains[i] ?? 1);
    o.connect(g); g.connect(amp);
    if (p.vib) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = p.vib; lg.gain.value = freq * 0.006;
      lfo.connect(lg); lg.connect(o.frequency); lfo.start(now); lfo.stop(now + dur + p.r);
    }
    oscs.push(o);
  });
  if (p.trem) {
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = p.trem; lg.gain.value = 0.3;
    lfo.connect(lg); lg.connect(amp.gain); lfo.start(now); lfo.stop(now + dur + p.r);
  }

  const peak = gain;
  const sustain = gain * p.s;
  let a = p.a, d = p.d;
  const body = Math.max(0.03, dur);
  if (a + d > body) { const k = body / (a + d); a *= k; d *= k; }

  amp.gain.setValueAtTime(0, now);
  amp.gain.linearRampToValueAtTime(peak, now + a);
  amp.gain.linearRampToValueAtTime(p.pluck ? sustain : sustain, now + a + d);
  amp.gain.setValueAtTime(sustain, now + body);
  amp.gain.linearRampToValueAtTime(0, now + body + p.r);

  oscs.forEach((o) => { o.start(now); o.stop(now + body + p.r + 0.02); });
  return now + body + p.r;
}
