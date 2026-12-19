


import * as analysis from "./analysis.js";
import * as dsp from "./dsp.js";

const SR = 44100;



function silence(n) { return new Float32Array(n); }

function addTone(pcm, startSec, durSec, freq, amp = 0.6, sr = SR) {
  const a = Math.floor(startSec * sr), b = Math.min(pcm.length, Math.floor((startSec + durSec) * sr));
  for (let i = a; i < b; i++) {
    const t = (i - a) / sr;

    const env = Math.min(1, t * 40) * Math.min(1, (b - i) / sr * 40); // short fade in/out
    pcm[i] += amp * env * Math.sin(2 * Math.PI * freq * t);
  }
}

function addBell(pcm, startSec, durSec, freq, amp = 0.7, sr = SR) {

  const a = Math.floor(startSec * sr), b = Math.min(pcm.length, Math.floor((startSec + durSec) * sr));
  const parts = [[1, 1], [2.76, 0.5], [5.4, 0.25]];
  for (let i = a; i < b; i++) {
    const t = (i - a) / sr;

    const decay = Math.exp(-t * 4);
    let s = 0;
    for (const [mult, g] of parts) s += g * Math.sin(2 * Math.PI * freq * mult * t);
    pcm[i] += amp * decay * s * 0.5;
  }
}

function addGlide(pcm, startSec, durSec, f0, f1, amp = 0.6, sr = SR) {
  const a = Math.floor(startSec * sr), b = Math.min(pcm.length, Math.floor((startSec + durSec) * sr));
  let phase = 0;
  for (let i = a; i < b; i++) {
    const t = (i - a) / (b - a);

    const f = f0 + (f1 - f0) * t;
    phase += (2 * Math.PI * f) / sr;

    const env = Math.min(1, (i - a) / sr * 40) * Math.min(1, (b - i) / sr * 40);
    pcm[i] += amp * env * Math.sin(phase);
  }
}

function addNoise(pcm, startSec, durSec, amp = 0.5, sr = SR) {
  const a = Math.floor(startSec * sr), b = Math.min(pcm.length, Math.floor((startSec + durSec) * sr));
  for (let i = a; i < b; i++) pcm[i] += amp * (Math.random() * 2 - 1);
}

function addChirp(pcm, startSec, durSec, f0, f1, amp = 0.5, sr = SR) {
  addGlide(pcm, startSec, durSec, f0, f1, amp, sr);
}



function makeSeedClips() {
  const clips = [];


  {
    const pcm = silence(SR * 2);
    addTone(pcm, 0.3, 1.2, 440);
    clips.push({ name: "440 Hz tone", category: "tonal", sampleRate: SR, pcm, expectedOnsetsSec: [0.3], expectedF0Hz: 440 });
  }

  {
    const pcm = silence(SR * 2.2);
    addTone(pcm, 0.2, 0.6, 440);
    addTone(pcm, 1.0, 0.7, 659.25);
    clips.push({ name: "two-tone melody", category: "tonal", sampleRate: SR, pcm, expectedOnsetsSec: [0.2, 1.0], expectedF0Hz: 440 });
  }

  {
    const pcm = silence(SR * 2);
    addBell(pcm, 0.25, 1.5, 330);
    clips.push({ name: "decaying bell", category: "tonal", sampleRate: SR, pcm, expectedOnsetsSec: [0.25], expectedF0Hz: 330 });
  }

  {
    const pcm = silence(SR * 1.8);
    addGlide(pcm, 0.3, 1.0, 800, 1200);
    clips.push({ name: "whistle glide", category: "tonal", sampleRate: SR, pcm, expectedOnsetsSec: [0.3], expectedF0Hz: 1000 });
  }


  {
    const pcm = silence(SR * 1.6);
    addNoise(pcm, 0.3, 0.9, 0.5);
    clips.push({ name: "white noise", category: "noisy", sampleRate: SR, pcm, expectedOnsetsSec: [0.3], expectedF0Hz: null });
  }

  {
    const pcm = silence(SR * 2.4);
    addNoise(pcm, 0.3, 0.2, 0.6);
    addNoise(pcm, 1.0, 0.2, 0.6);
    addNoise(pcm, 1.7, 0.2, 0.6);
    clips.push({ name: "noise-burst train", category: "noisy", sampleRate: SR, pcm, expectedOnsetsSec: [0.3, 1.0, 1.7], expectedF0Hz: null });
  }

  {
    const pcm = silence(SR * 1.6);
    addChirp(pcm, 0.3, 0.6, 200, 6000);
    clips.push({ name: "chirp 200->6000", category: "noisy", sampleRate: SR, pcm, expectedOnsetsSec: [0.3], expectedF0Hz: null });
  }

  return clips;
}


const REAL_CLIPS = [];



const ONSET_TOL_SEC = 0.08;

function scoreOnsets(detectedSec, expectedSec) {
  const matchedExpected = new Set();
  let tp = 0;
  for (const d of detectedSec) {
    let best = -1, bestDist = Infinity;
    for (let j = 0; j < expectedSec.length; j++) {
      if (matchedExpected.has(j)) continue;
      const dist = Math.abs(d - expectedSec[j]);
      if (dist <= ONSET_TOL_SEC && dist < bestDist) { bestDist = dist; best = j; }
    }
    if (best >= 0) { matchedExpected.add(best); tp++; }
  }
  const fp = detectedSec.length - tp;
  const fn = expectedSec.length - tp;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;

  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;

  return { tp, fp, fn, precision, recall };
}

function centsError(measuredHz, expectedHz) {
  if (!measuredHz || !expectedHz) return null;
  return Math.abs(1200 * Math.log2(measuredHz / expectedHz));

}

function runClip(clip) {
  const a = analysis.analyze(clip.pcm, clip.sampleRate);
  const onsets = analysis.detectOnsets(a.frames);
  const events = analysis.generateEvents(a.frames, onsets, clip.sampleRate);
  const detectedSec = events.map((e) => e.startSample / clip.sampleRate);

  const onset = scoreOnsets(detectedSec, clip.expectedOnsetsSec);

  let pitchErrCents = null, measuredF0 = null;
  if (clip.expectedF0Hz != null && events.length > 0) {

    let best = events[0];
    for (const e of events) if (e.features.rms > best.features.rms) best = e;
    measuredF0 = best.features.pitchConfidence >= 0.35 ? best.features.fundamentalHz : best.features.dominantHz;
    pitchErrCents = centsError(measuredF0, clip.expectedF0Hz);
  }
  return { onset, pitchErrCents, measuredF0, detected: detectedSec.length };
}

function pct(x) { return (x * 100).toFixed(0) + "%"; }

function report(title, clips) {
  console.log(`\n=== ${title} ===`);
  const byCat = { tonal: [], noisy: [] };
  const header = ["clip", "cat", "detected", "precision", "recall", "f0 err (cents)"];
  console.log(header.map((h) => h.padEnd(18)).join(""));
  for (const clip of clips) {
    const r = runClip(clip);
    byCat[clip.category]?.push(r);
    const f0 = r.pitchErrCents == null ? "—" : `${r.pitchErrCents.toFixed(0)} (${Math.round(r.measuredF0)}Hz)`;
    console.log([
      clip.name.padEnd(18),
      clip.category.padEnd(18),
      String(r.detected).padEnd(18),
      pct(r.onset.precision).padEnd(18),
      pct(r.onset.recall).padEnd(18),
      f0.padEnd(18),
    ].join(""));
  }

  for (const cat of ["tonal", "noisy"]) {
    const rs = byCat[cat];
    if (!rs.length) continue;
    const avgP = rs.reduce((s, r) => s + r.onset.precision, 0) / rs.length;

    const avgR = rs.reduce((s, r) => s + r.onset.recall, 0) / rs.length;

    const pitchRs = rs.filter((r) => r.pitchErrCents != null);
    const avgCents = pitchRs.length ? pitchRs.reduce((s, r) => s + r.pitchErrCents, 0) / pitchRs.length : null;

    console.log(`  [${cat}] onset precision ${pct(avgP)}, recall ${pct(avgR)}` +
      (avgCents != null ? `, mean pitch error ${avgCents.toFixed(0)} cents` : ``));
  }
}

console.log("BUNYI note-extraction validation harness");
console.log("SYNTHETIC SEED SET — generated clips with known ground truth, not real recordings.");
console.log(`Onset match tolerance: ±${(ONSET_TOL_SEC * 1000).toFixed(0)} ms. Pitch accuracy in cents.`);

report("SYNTHETIC SEED", makeSeedClips());
if (REAL_CLIPS.length) report("REAL LABELLED CLIPS", REAL_CLIPS);
else console.log("\n(No real labelled clips present — add them to REAL_CLIPS to benchmark on real audio.)");

process.exit(0);
