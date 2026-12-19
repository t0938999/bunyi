


import * as dsp from "./dsp.js";

const FFT_SIZE = 2048;
const HOP = 512;


export function analyze(pcm, sampleRate) {
  const window = dsp.hann(FFT_SIZE);
  const frames = [];
  const magMatrix = [];
  let prevMag = null;
  for (let start = 0; start + FFT_SIZE <= pcm.length; start += HOP) {
    const frame = pcm.subarray(start, start + FFT_SIZE);
    const mag = dsp.magnitudeSpectrum(frame, window);
    const centroid = dsp.spectralCentroid(mag, sampleRate);
    const f0 = dsp.estimateF0(frame, sampleRate);
    const chroma = dsp.chromagram(mag, sampleRate);
    const features = {
      rms: dsp.rms(frame),
      dominantHz: dsp.dominantFrequency(mag, sampleRate),
      fundamentalHz: f0.hz,
      pitchConfidence: f0.confidence,
      centroidHz: centroid,
      bandwidthHz: dsp.spectralBandwidth(mag, sampleRate, centroid),
      flux: dsp.spectralFlux(mag, prevMag),
      chroma,
      pitchClass: dsp.dominantPitchClass(chroma),
    };
    frames.push({ startSample: start, endSample: start + FFT_SIZE, features });
    magMatrix.push(mag);
    prevMag = mag;
  }
  return { frames, magMatrix, sampleRate, fftSize: FFT_SIZE, hop: HOP };
}


export function detectOnsets(frames) {
  const flux = frames.map((f) => f.features.flux);
  if (flux.length === 0) return [];
  const mean = flux.reduce((a, b) => a + b, 0) / flux.length;

  const max = Math.max(...flux);
  const threshold = Math.max(mean * 1.5, max * 0.1);
  const onsets = [];
  for (let i = 1; i < flux.length - 1; i++) {
    if (flux[i] > threshold && flux[i] >= flux[i - 1] && flux[i] > flux[i + 1]) onsets.push(i);
  }
  return onsets;
}


export function generateEvents(frames, onsets, sampleRate) {
  const events = [];
  const maxNoteSec = 2.0;
  for (let k = 0; k < onsets.length; k++) {
    const fi = onsets[k];
    const startSample = frames[fi].startSample;
    let endSample;
    if (k + 1 < onsets.length) {
      endSample = frames[onsets[k + 1]].startSample;
    } else {

      const onsetRms = frames[fi].features.rms;
      let decayFrame = frames.length - 1;
      for (let j = fi + 1; j < frames.length; j++) {
        if (frames[j].features.rms < onsetRms * 0.4) { decayFrame = j; break; }
      }
      endSample = Math.min(
        frames[decayFrame].endSample,
        startSample + Math.floor(maxNoteSec * sampleRate)
      );
    }
    events.push({
      startSample,
      endSample,
      features: { ...frames[fi].features },
      ruleId: null,
    });
  }
  return events;
}
