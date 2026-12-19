


import * as dsp from "./dsp.js";


const DEFAULT_MODEL_URL =
  "https://raw.githubusercontent.com/spotify/basic-pitch-ts/main/model/model.json";

function modelUrl() {
  if (typeof globalThis !== "undefined" && globalThis.BUNYI_BASIC_PITCH_MODEL_URL) {
    return String(globalThis.BUNYI_BASIC_PITCH_MODEL_URL);
  }
  return DEFAULT_MODEL_URL;
}


const BASIC_PITCH_SR = 22050;

function resampleLinear(pcm, fromSr, toSr) {
  if (fromSr === toSr) return pcm;
  const ratio = toSr / fromSr;

  const outLen = Math.max(1, Math.round(pcm.length * ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const src = i / ratio;

    const i0 = Math.floor(src);
    const i1 = Math.min(pcm.length - 1, i0 + 1);
    const frac = src - i0;
    out[i] = pcm[i0] * (1 - frac) + pcm[i1] * frac;
  }
  return out;
}


function measureFeatures(pcm, startSample, endSample, sampleRate) {
  const FFT = 2048;
  const n = Math.max(1, endSample - startSample);
  const win = pcm.subarray(startSample, Math.min(pcm.length, startSample + Math.min(n, FFT)));

  const frame = new Float32Array(FFT);
  frame.set(win.subarray(0, Math.min(win.length, FFT)));
  const hann = dsp.hann(FFT);
  const mag = dsp.magnitudeSpectrum(frame, hann);
  const centroid = dsp.spectralCentroid(mag, sampleRate);
  const f0 = dsp.estimateF0(frame, sampleRate);
  return {
    rms: dsp.rms(pcm.subarray(startSample, endSample)),
    dominantHz: dsp.dominantFrequency(mag, sampleRate),
    fundamentalHz: f0.hz,
    pitchConfidence: f0.confidence,
    centroidHz: centroid,
    bandwidthHz: dsp.spectralBandwidth(mag, sampleRate, centroid),
    flux: 0,
  };
}


export function notesToEvents(notes, pcm, sampleRate) {
  const events = [];
  const sorted = [...notes].sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);
  for (const nt of sorted) {

    const startSample = Math.min(
      Math.max(0, pcm.length - 1),
      Math.max(0, Math.round(nt.startTimeSeconds * sampleRate))
    );
    const endSample = Math.min(
      pcm.length,
      Math.max(startSample + 1, Math.round((nt.startTimeSeconds + nt.durationSeconds) * sampleRate))
    );
    const features = measureFeatures(pcm, startSample, endSample, sampleRate);

    const amp = Number.isFinite(nt.amplitude) ? Math.min(1, Math.max(0, nt.amplitude)) : features.pitchConfidence;
    features.pitchConfidence = amp;

    features.fundamentalHz = 440 * Math.pow(2, (nt.pitchMidi - 69) / 12);

    events.push({ startSample, endSample, features, ruleId: null });
  }
  return events;
}


export async function extractEvents(pcm, sampleRate) {

  const bp = await import("@spotify/basic-pitch");
  const { BasicPitch, outputToNotesPoly, noteFramesToTime } = bp;

  const basicPitch = new BasicPitch(modelUrl());
  const resampled = resampleLinear(pcm, sampleRate, BASIC_PITCH_SR);

  const frames = [];
  const onsets = [];
  const contours = [];
  await basicPitch.evaluateModel(
    resampled,
    (f, o, c) => {
      for (const row of f) frames.push(row);
      for (const row of o) onsets.push(row);
      for (const row of c) contours.push(row);
    },
    () => {}
  );

  const noteEvents = outputToNotesPoly(frames, onsets, 0.25, 0.25, 5);
  const timed = noteFramesToTime(noteEvents);
  return notesToEvents(timed, pcm, sampleRate);
}
