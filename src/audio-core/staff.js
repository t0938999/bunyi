



const PC_STEP   = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const PC_SHARP  = [false, true, false, true, false, false, true, false, true, false, true, false];


export function midiToDiatonicStep(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1; // MIDI 0 is C-1, so C0 = midi 12

  return octave * 7 + PC_STEP[pc];
}

export function midiNeedsAccidental(midi) {
  const pc = ((midi % 12) + 12) % 12;
  return PC_SHARP[pc];
}


const CLEF_BOTTOM_MIDI = { treble: 64, bass: 43 };


export function staffPosition(midi, clef) {
  const bottom = CLEF_BOTTOM_MIDI[clef] ?? CLEF_BOTTOM_MIDI.treble;
  const pos = midiToDiatonicStep(midi) - midiToDiatonicStep(bottom);
  return { staffPos: pos, needsAccidental: midiNeedsAccidental(midi) };
}


const INSTRUMENT_RANGE = {
  violin:     { lo: 55, hi: 103, clef: "treble" },
  cello:      { lo: 36, hi: 76,  clef: "bass" },
  aguitar:    { lo: 40, hi: 84,  clef: "treble" },
  eguitar:    { lo: 40, hi: 86,  clef: "treble" },
  harp:       { lo: 24, hi: 103, clef: "treble" },
  piano:      { lo: 21, hi: 108, clef: "treble" },
  epiano:     { lo: 28, hi: 103, clef: "treble" },
  flute:      { lo: 60, hi: 96,  clef: "treble" },
  clarinet:   { lo: 50, hi: 94,  clef: "treble" },
  marimba:    { lo: 45, hi: 96,  clef: "treble" },
  vibraphone: { lo: 53, hi: 89,  clef: "treble" },
  synth:      { lo: 36, hi: 96,  clef: "treble" },
  ambient:    { lo: 36, hi: 96,  clef: "treble" },
};


export function clefForInstrument(instrumentId) {
  const r = INSTRUMENT_RANGE[instrumentId] || { lo: 48, hi: 84, clef: "treble" };
  return { clef: r.clef, lo: r.lo, hi: r.hi };
}


export function quantizeDuration(durationSec, bpm = 120) {
  const beat = 60 / bpm;

  const beats = durationSec / beat;

  if (beats >= 3) return "whole";
  if (beats >= 1.5) return "half";
  if (beats >= 0.75) return "quarter";
  if (beats >= 0.375) return "eighth";
  return "sixteenth";
}
