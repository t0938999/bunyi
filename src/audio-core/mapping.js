


export const DEFAULT_CONFIG = {
  pitchSource: "frequency",
  referenceHz: 440,
  transpose: 0,
  scale: "chromatic",
  minPitchConfidence: 0.35,

  colorEncoding: "default",
};

const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  pentatonic: [0, 2, 4, 7, 9],
};

export function frequencyToMidi(hz, referenceHz = 440) {
  if (hz <= 0) return 69;
  return Math.round(69 + 12 * Math.log2(hz / referenceHz));

}

export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);

}

function quantizeToScale(midi, scale) {
  const degrees = SCALES[scale] || SCALES.chromatic;
  const pc = ((midi % 12) + 12) % 12;
  let best = degrees[0], bestDist = 99;
  for (const d of degrees) {
    const dist = Math.min(Math.abs(d - pc), 12 - Math.abs(d - pc));
    if (dist < bestDist) { bestDist = dist; best = d; }
  }
  return midi - pc + best;
}


export function interpret(event, config, sampleRate) {
  const f = event.features;
  const durationSec = Math.max(0.05, (event.endSample - event.startSample) / sampleRate);

  const velocity = Math.max(1, Math.min(127, Math.round(f.rms * 900)));

  let midi = null;
  let pitched = false;
  let rule;

  if (config.pitchSource === "intensity") {
    midi = quantizeToScale(48 + Math.round(f.rms * 48) + config.transpose, config.scale);
    pitched = true;
    rule = `Intensity (RMS ${f.rms.toFixed(3)}) → pitch; ${config.scale} scale, transpose ${config.transpose}.`;
  } else {
    const useHz = f.pitchConfidence >= config.minPitchConfidence ? f.fundamentalHz : f.dominantHz;
    if (f.pitchConfidence >= config.minPitchConfidence && useHz > 0) {
      midi = quantizeToScale(frequencyToMidi(useHz, config.referenceHz) + config.transpose, config.scale);
      pitched = true;
      rule = `Fundamental ${useHz.toFixed(1)} Hz (confidence ${(f.pitchConfidence * 100).toFixed(0)}%) → MIDI; ${config.scale} scale, transpose ${config.transpose}.`;
    } else {
      rule = `Pitch confidence ${(f.pitchConfidence * 100).toFixed(0)}% below ${(config.minPitchConfidence * 100).toFixed(0)}% — treated as non-pitched texture, no invented pitch.`;
    }
  }

  return { midi, velocity, durationSec, pitched, rule };
}

const PITCH_SOURCES = ["frequency", "intensity"];
const SCALE_NAMES = ["chromatic", "major", "pentatonic"];
const COLOR_ENCODINGS = ["default", "pitch-class", "loudness"];

function clampNumber(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}


export function serializeConfig(config) {
  const c = { ...DEFAULT_CONFIG, ...(config || {}) };
  const params = new URLSearchParams();
  params.set("p", PITCH_SOURCES.includes(c.pitchSource) ? c.pitchSource : DEFAULT_CONFIG.pitchSource);
  params.set("t", String(clampNumber(c.transpose, -48, 48, DEFAULT_CONFIG.transpose)));
  params.set("s", SCALE_NAMES.includes(c.scale) ? c.scale : DEFAULT_CONFIG.scale);
  params.set("r", String(clampNumber(c.referenceHz, 20, 20000, DEFAULT_CONFIG.referenceHz)));
  params.set("c", String(clampNumber(c.minPitchConfidence, 0, 1, DEFAULT_CONFIG.minPitchConfidence)));
  params.set("e", COLOR_ENCODINGS.includes(c.colorEncoding) ? c.colorEncoding : DEFAULT_CONFIG.colorEncoding);
  return params.toString();
}


export function deserializeConfig(str) {
  const base = { ...DEFAULT_CONFIG };
  if (!str || typeof str !== "string") return base;
  let s = str.trim();
  if (s.startsWith("#")) s = s.slice(1);
  if (s.startsWith("m=")) s = s.slice(2);
  let params;
  try { params = new URLSearchParams(s); } catch { return base; }
  const p = params.get("p");
  if (PITCH_SOURCES.includes(p)) base.pitchSource = p;
  const scale = params.get("s");
  if (SCALE_NAMES.includes(scale)) base.scale = scale;
  if (params.has("t")) base.transpose = Math.round(clampNumber(params.get("t"), -48, 48, DEFAULT_CONFIG.transpose));
  if (params.has("r")) base.referenceHz = clampNumber(params.get("r"), 20, 20000, DEFAULT_CONFIG.referenceHz);
  if (params.has("c")) base.minPitchConfidence = clampNumber(params.get("c"), 0, 1, DEFAULT_CONFIG.minPitchConfidence);
  const enc = params.get("e");
  if (COLOR_ENCODINGS.includes(enc)) base.colorEncoding = enc;
  return base;
}


export function interpretAll(events, config, sampleRate) {
  return events.map((e) => {
    const note = interpret(e, config, sampleRate);
    e.ruleId = note.rule;
    return note;
  });
}
