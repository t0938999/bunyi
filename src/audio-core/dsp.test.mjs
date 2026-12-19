
import * as dsp from "./dsp.js";
import * as mapping from "./mapping.js";
import * as analysis from "./analysis.js";
import * as soundscape from "./soundscape.js";
import * as edits from "./edits.js";
import * as cursor from "./cursor.js";
import * as staff from "./staff.js";
import * as basicPitch from "./basic-pitch.js";
import * as wav from "./wav.js";
import * as timewin from "./timewin.js";

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) { pass++; } else { fail++; console.error("FAIL:", name); } }
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }


{
  const N = 2048, sr = 44100, f = 440;
  const frame = new Float32Array(N);
  for (let i = 0; i < N; i++) frame[i] = Math.sin((2 * Math.PI * f * i) / sr);

  const mag = dsp.magnitudeSpectrum(frame, dsp.hann(N));
  const dom = dsp.dominantFrequency(mag, sr);
  ok("dominant frequency ~440Hz", approx(dom, 440, sr / N * 2));

}


{
  const N = 1024, frame = new Float32Array(N);
  for (let i = 0; i < N; i++) frame[i] = Math.sin((2 * Math.PI * 50 * i) / N);

  ok("rms ~0.707", approx(dsp.rms(frame), 0.707, 0.02));
}


for (const f of [55, 100, 220, 440, 880]) {
  const N = 4096, sr = 44100, frame = new Float32Array(N);
  for (let i = 0; i < N; i++) frame[i] = Math.sin((2 * Math.PI * f * i) / sr);

  const r = dsp.estimateF0(frame, sr);
  ok(`F0 ~${f}Hz (got ${r.hz.toFixed(1)}, conf ${r.confidence.toFixed(2)})`, approx(r.hz, f, f * 0.05) && r.confidence > 0.6);
}


ok("440Hz -> MIDI 69", mapping.frequencyToMidi(440) === 69);
ok("880Hz -> MIDI 81", mapping.frequencyToMidi(880) === 81);
ok("220Hz -> MIDI 57", mapping.frequencyToMidi(220) === 57);


{
  const frames = [];
  for (let i = 0; i < 10; i++) frames.push({ startSample: i * 512, endSample: i * 512 + 2048, features: { rms: 0.1, flux: 0 } });
  const onsets = [1, 4, 7];
  const events = analysis.generateEvents(frames, onsets, 44100);
  let overlap = false;
  for (let i = 1; i < events.length; i++) if (events[i].startSample < events[i - 1].endSample) overlap = true;
  ok("events non-overlapping", !overlap);
  ok("first event ends at next onset start", events[0].endSample === frames[4].startSample);
}


{
  const event = { startSample: 0, endSample: 22050, features: { rms: 0.3, dominantHz: 440, fundamentalHz: 440, pitchConfidence: 0.9, centroidHz: 500, bandwidthHz: 100, flux: 1 } };
  const snapshot = { ...event.features };
  const a = mapping.interpret(event, { ...mapping.DEFAULT_CONFIG, transpose: 0 }, 44100);
  const b = mapping.interpret(event, { ...mapping.DEFAULT_CONFIG, transpose: 12 }, 44100);
  ok("transpose shifts pitch by octave", b.midi - a.midi === 12);
  ok("features unchanged by interpretation", JSON.stringify(event.features) === JSON.stringify(snapshot));
}


{

  const mk = (i, rms, centroid, bandwidth, flux) => ({
    startSample: i * 512, endSample: i * 512 + 2048,
    features: { rms, centroidHz: centroid, bandwidthHz: bandwidth, flux, dominantHz: centroid, fundamentalHz: centroid, pitchConfidence: 0.8 },
  });
  const frames = [];

  for (let i = 0; i < 8; i++) frames.push(mk(i, 0.001, 200, 100, 0));

  frames.push(mk(8, 0.9, 2000, 400, 40));
  for (let i = 9; i < 12; i++) frames.push(mk(i, 0.05, 1500, 300, 5));

  const blockA = [[0.3, 1000, 200, 10], [0.4, 1100, 210, 12], [0.35, 1050, 205, 11], [0.3, 1000, 200, 10], [0.4, 1100, 210, 12], [0.35, 1050, 205, 11]];
  for (let i = 0; i < 6; i++) frames.push(mk(12 + i, ...blockA[i]));
  for (let i = 0; i < 6; i++) frames.push(mk(18 + i, 0.02, 300, 150, 1));
  for (let i = 0; i < 6; i++) frames.push(mk(24 + i, ...blockA[i]));
  const summary = soundscape.summarizeSoundscape(frames, 44100);
  ok("soundscape finds a loud event at the peak", summary.loudEvents.some((e) => e.startSample === 8 * 512));
  ok("soundscape finds a quiet gap in the silent run", summary.quietGaps.some((g) => g.startSample === 0));
  ok("soundscape finds a recurrence", summary.recurrences.length > 0);
  ok("soundscape reports rmsPeak", approx(summary.rmsPeak, 0.9, 1e-6));
}


for (const scale of ["chromatic", "major", "pentatonic"]) {
  const cfg = { pitchSource: "intensity", referenceHz: 442, transpose: 7, scale, minPitchConfidence: 0.5 };
  const round = mapping.deserializeConfig(mapping.serializeConfig(cfg));
  ok(`mapping round-trip stable (${scale})`,
    round.pitchSource === cfg.pitchSource && round.referenceHz === cfg.referenceHz &&
    round.transpose === cfg.transpose && round.scale === cfg.scale && round.minPitchConfidence === cfg.minPitchConfidence);

  ok(`mapping serialise idempotent (${scale})`, mapping.serializeConfig(cfg) === mapping.serializeConfig(round));
}
{
  const garbage = mapping.deserializeConfig("p=nonsense&s=weird&t=notanumber&r=&c=99");
  ok("mapping deserialise clamps garbage to defaults",
    garbage.pitchSource === mapping.DEFAULT_CONFIG.pitchSource &&
    garbage.scale === mapping.DEFAULT_CONFIG.scale &&
    garbage.transpose === mapping.DEFAULT_CONFIG.transpose &&
    garbage.minPitchConfidence === 1);
  const empty = mapping.deserializeConfig("");
  ok("mapping deserialise empty -> defaults", JSON.stringify(empty) === JSON.stringify(mapping.DEFAULT_CONFIG));
  ok("mapping deserialise tolerates #m= prefix", mapping.deserializeConfig("#m=" + mapping.serializeConfig({ ...mapping.DEFAULT_CONFIG, transpose: 3 })).transpose === 3);
}


{
  const note = { midi: 60, velocity: 80, durationSec: 0.5, pitched: true, rule: "measured" };
  const snapshot = JSON.stringify(note);
  const up = edits.applyEdit(note, { type: "nudge", semitones: 1 });
  ok("nudge +1 shifts midi by 1", up.midi === 61);
  ok("nudge flags userEdited", up.userEdited === true);
  ok("nudge preserves original measured values", up.original.midi === 60 && up.original.rule === "measured");
  ok("nudge does not mutate input note", JSON.stringify(note) === snapshot);
  const down = edits.applyEdit(up, { type: "nudge", semitones: -1 });
  ok("second nudge keeps the FIRST original snapshot", down.original.midi === 60 && down.midi === 60);
  const del = edits.applyEdit(note, { type: "delete" });
  ok("delete flags deleted + userEdited", del.deleted === true && del.userEdited === true);
  ok("delete does not mutate input note", JSON.stringify(note) === snapshot);
  const list = [note, del, { midi: 64, velocity: 70, durationSec: 0.3, pitched: true, rule: "m2" }];
  ok("effectiveNotes drops deleted", edits.effectiveNotes(list).length === 2);

  const tex = edits.applyEdit({ midi: null, velocity: 40, durationSec: 0.2, pitched: false, rule: "texture" }, { type: "nudge", semitones: 1 });
  ok("nudge leaves non-pitched note unpitched", tex.midi === null);
}
{

  const event = { startSample: 0, endSample: 22050, features: { rms: 0.3, dominantHz: 440, fundamentalHz: 440, pitchConfidence: 0.9, centroidHz: 500, bandwidthHz: 100, flux: 1 } };
  const featRef = event.features;
  const featSnap = JSON.stringify(event.features);
  const note = mapping.interpret(event, { ...mapping.DEFAULT_CONFIG }, 44100);
  edits.applyEdit(note, { type: "nudge", semitones: 2 });
  ok("edit never touches source features object identity", event.features === featRef);
  ok("edit never touches source features content", JSON.stringify(event.features) === featSnap);
}


{
  ok("cursor fraction at t=0 is 0", cursor.cursorFraction(0, 2) === 0);
  ok("cursor fraction at midpoint is 0.5", approx(cursor.cursorFraction(1, 2), 0.5, 1e-9));
  ok("cursor fraction clamps past end to 1", cursor.cursorFraction(5, 2) === 1);
  ok("cursor fraction clamps negative to 0", cursor.cursorFraction(-1, 2) === 0);
  ok("cursor fraction with zero total is 0 (no divide-by-zero)", cursor.cursorFraction(1, 0) === 0);
  ok("cursorX scales to width", approx(cursor.cursorX(1, 2, 400), 200, 1e-9));
  ok("cursor isFinished at end", cursor.isFinished(2, 2) === true && cursor.isFinished(1.9, 2) === false);
}


{

  ok("treble E4 on bottom line", staff.staffPosition(64, "treble").staffPos === 0);
  ok("treble G4 on 2nd line", staff.staffPosition(67, "treble").staffPos === 2);
  ok("treble F5 on top line", staff.staffPosition(77, "treble").staffPos === 8);
  ok("treble middle-C (C4) below staff (ledger)", staff.staffPosition(60, "treble").staffPos < 0);

  ok("bass G2 on bottom line", staff.staffPosition(43, "bass").staffPos === 0);
  ok("bass middle-C (C4) above bass staff", staff.staffPosition(60, "bass").staffPos > 8);

  ok("diatonic step strictly increases across octave boundary B4->C5",
    staff.midiToDiatonicStep(72) > staff.midiToDiatonicStep(71));

  ok("C#5 flagged as accidental", staff.staffPosition(73, "treble").needsAccidental === true);
  ok("C5 not flagged as accidental", staff.staffPosition(72, "treble").needsAccidental === false);

  ok("cello uses bass clef", staff.clefForInstrument("cello").clef === "bass");
  ok("flute uses treble clef", staff.clefForInstrument("flute").clef === "treble");
  ok("unknown instrument falls back to treble", staff.clefForInstrument("zzz").clef === "treble");
}


{
  const sr = 22050;
  const pcm = new Float32Array(sr);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);

  const notes = [
    { startTimeSeconds: 0.5, durationSeconds: 0.2, pitchMidi: 69, amplitude: 0.8 },
    { startTimeSeconds: 0.0, durationSeconds: 0.1, pitchMidi: 60, amplitude: 0.3 },
  ];
  const ev = basicPitch.notesToEvents(notes, pcm, sr);
  ok("basic-pitch: one event per note", ev.length === 2);
  ok("basic-pitch: events sorted by start", ev[0].startSample < ev[1].startSample);
  const e = ev[1];
  ok("basic-pitch: startSample from note time", e.startSample === Math.round(0.5 * sr));
  ok("basic-pitch: endSample from note end", e.endSample === Math.round(0.7 * sr));
  ok("basic-pitch: ruleId null (set by mapping engine)", e.ruleId === null);
  ok("basic-pitch: features snapshot present", typeof e.features.rms === "number" && typeof e.features.centroidHz === "number");
  ok("basic-pitch: pitchConfidence from amplitude", approx(e.features.pitchConfidence, 0.8, 1e-9));
  ok("basic-pitch: fundamental anchored to MIDI 69 (A4=440)", approx(e.features.fundamentalHz, 440, 0.5));

  const edge = basicPitch.notesToEvents(
    [{ startTimeSeconds: 10, durationSeconds: 5, pitchMidi: 60, amplitude: 0.5 }], pcm, sr
  )[0];
  ok("basic-pitch: endSample clamped to pcm length", edge.endSample <= pcm.length);
  ok("basic-pitch: start/end stay ordered after clamp", edge.endSample > edge.startSample);
  ok("basic-pitch: does not mutate input note", notes[0].amplitude === 0.8 && notes[0].pitchMidi === 69);
}


{
  const N = 2048, sr = 44100;

  const frame = new Float32Array(N);
  for (let i = 0; i < N; i++) frame[i] = Math.sin((2 * Math.PI * 440 * i) / sr);

  const mag = dsp.magnitudeSpectrum(frame, dsp.hann(N));
  const chroma = dsp.chromagram(mag, sr);
  ok("chromagram has 12 bins", chroma.length === 12);
  ok("chromagram A4 -> dominant pitch class A (9)", dsp.dominantPitchClass(chroma) === 9);

  const cframe = new Float32Array(N);
  for (let i = 0; i < N; i++) cframe[i] = Math.sin((2 * Math.PI * 261.63 * i) / sr);

  const cchroma = dsp.chromagram(dsp.magnitudeSpectrum(cframe, dsp.hann(N)), sr);
  ok("chromagram C4 -> dominant pitch class C (0)", dsp.dominantPitchClass(cchroma) === 0);

  ok("dominantPitchClass of zeros is 0", dsp.dominantPitchClass(new Float32Array(12)) === 0);
}


{
  const sr = 44100, pcm = new Float32Array(sr);
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);

  const a = analysis.analyze(pcm, sr);
  ok("analyze frames carry a 12-bin chroma", a.frames.length > 0 && a.frames[0].features.chroma.length === 12);
  ok("analyze frames carry pitchClass A (9) for an A4 tone", a.frames[Math.floor(a.frames.length / 2)].features.pitchClass === 9);

}


{
  const cfg = { ...mapping.DEFAULT_CONFIG, colorEncoding: "pitch-class" };
  const round = mapping.deserializeConfig(mapping.serializeConfig(cfg));
  ok("colorEncoding round-trips in the share spec", round.colorEncoding === "pitch-class");
  const loud = mapping.deserializeConfig(mapping.serializeConfig({ ...mapping.DEFAULT_CONFIG, colorEncoding: "loudness" }));
  ok("colorEncoding loudness round-trips", loud.colorEncoding === "loudness");
  ok("colorEncoding bad value clamps to default", mapping.deserializeConfig("e=nonsense").colorEncoding === "default");
  ok("default config colorEncoding is 'default'", mapping.DEFAULT_CONFIG.colorEncoding === "default");

  const event = { startSample: 0, endSample: 22050, features: { rms: 0.3, dominantHz: 440, fundamentalHz: 440, pitchConfidence: 0.9, centroidHz: 500, bandwidthHz: 100, flux: 1 } };
  const a = mapping.interpret(event, { ...mapping.DEFAULT_CONFIG, colorEncoding: "default" }, 44100);
  const b = mapping.interpret(event, { ...mapping.DEFAULT_CONFIG, colorEncoding: "loudness" }, 44100);
  ok("colour encoding does not affect interpretation", a.midi === b.midi && a.velocity === b.velocity);
}


{
  const sr = 8000;
  const pcm = new Float32Array([0, 0.5, -0.5, 1, -1, 1.5, -1.5]);
  const buf = wav.encodeWav(pcm, sr);
  const view = new DataView(buf);
  const str = (o, n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(view.getUint8(o + i)); return s; };
  ok("wav RIFF magic", str(0, 4) === "RIFF");
  ok("wav WAVE format", str(8, 4) === "WAVE");
  ok("wav fmt chunk", str(12, 4) === "fmt ");
  ok("wav data chunk", str(36, 4) === "data");
  ok("wav audioFormat PCM=1", view.getUint16(20, true) === 1);
  ok("wav mono", view.getUint16(22, true) === 1);
  ok("wav sample rate", view.getUint32(24, true) === sr);
  ok("wav 16-bit", view.getUint16(34, true) === 16);
  ok("wav byteRate = sr*2", view.getUint32(28, true) === sr * 2);
  ok("wav blockAlign = 2", view.getUint16(32, true) === 2);
  ok("wav data size = samples*2", view.getUint32(40, true) === pcm.length * 2);
  ok("wav total byte length = 44 + data", buf.byteLength === 44 + pcm.length * 2);

  const q = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767);
  let sampOk = true;
  for (let i = 0; i < pcm.length; i++) if (view.getInt16(44 + i * 2, true) !== q(pcm[i])) sampOk = false;
  ok("wav PCM samples round-trip (clamped + quantised)", sampOk);
  ok("wav clamps > 1 to full-scale positive", view.getInt16(44 + 5 * 2, true) === 32767);
  ok("wav clamps < -1 to full-scale negative", view.getInt16(44 + 6 * 2, true) === -32767);
}


{
  const full = timewin.fullWindow();
  ok("full window is 0..1", full.start === 0 && full.end === 1);
  ok("isFullWindow true for full", timewin.isFullWindow(full));

  const z = timewin.zoomWindow(full, 0.5, 0.5);
  ok("zoom 0.5 centred -> 0.25..0.75", approx(z.start, 0.25, 1e-9) && approx(z.end, 0.75, 1e-9));
  ok("zoomed window is not full", !timewin.isFullWindow(z));

  const tiny = timewin.zoomWindow(full, 0.0001, 0.5);
  ok("zoom clamps to MIN_WINDOW", approx(tiny.end - tiny.start, timewin.MIN_WINDOW, 1e-9));

  const panned = timewin.panWindow(z, 0.9);
  ok("pan clamps right edge to 1", approx(panned.end, 1, 1e-9));
  ok("pan preserves window width", approx(panned.end - panned.start, z.end - z.start, 1e-9));
  const pannedL = timewin.panWindow(z, -0.9);
  ok("pan clamps left edge to 0", approx(pannedL.start, 0, 1e-9));

  ok("localToClip midpoint of 0.25..0.75 is 0.5", approx(timewin.localToClip(z, 0.5), 0.5, 1e-9));
  ok("clipToLocal of 0.5 in 0.25..0.75 is 0.5", approx(timewin.clipToLocal(z, 0.5), 0.5, 1e-9));
  ok("clipToLocal outside window is null", timewin.clipToLocal(z, 0.1) === null);

  ok("localToSample maps window edge to sample", timewin.localToSample(z, 0, 1000) === 250);
  ok("localToSample clamps into [0,total]", timewin.localToSample(full, 2, 1000) === 1000);
  const seg = timewin.windowToSamples(z, 1000);
  ok("windowToSamples gives the visible interval", seg.start === 250 && seg.end === 750);

  const out = timewin.zoomWindow(z, 4, 0.5);
  ok("zoom out clamps back to full", timewin.isFullWindow(out));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
