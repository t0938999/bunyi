
declare module "@/audio-core/analysis.js" {
  export function analyze(pcm: Float32Array, sampleRate: number): {
    frames: Array<{ startSample: number; endSample: number; features: Features }>;
    magMatrix: Float32Array[];
    sampleRate: number; fftSize: number; hop: number;
  };
  export function detectOnsets(frames: any[]): number[];
  export function generateEvents(frames: any[], onsets: number[], sampleRate: number): BunyiEvent[];
}
declare module "@/audio-core/mapping.js" {
  export const DEFAULT_CONFIG: MappingConfig;
  export function frequencyToMidi(hz: number, referenceHz?: number): number;
  export function midiToFrequency(midi: number): number;
  export function interpret(event: BunyiEvent, config: MappingConfig, sampleRate: number): BunyiNote;
  export function interpretAll(events: BunyiEvent[], config: MappingConfig, sampleRate: number): BunyiNote[];
  export function serializeConfig(config: MappingConfig): string;
  export function deserializeConfig(str: string): MappingConfig;
}
declare module "@/audio-core/instruments.js" {
  export const INSTRUMENTS: Array<{ id: string; name: string; family: string }>;
  export function playNote(ctx: AudioContext, dest: AudioNode, id: string, freq: number, start: number, dur: number, gain?: number): number;
}
declare module "@/audio-core/dsp.js" {
  export function fft(re: Float32Array, im: Float32Array): void;
  export function hann(n: number): Float32Array;
  export function magnitudeSpectrum(frame: Float32Array, window: Float32Array): Float32Array;
  export function rms(frame: Float32Array): number;
  export function spectralCentroid(mag: Float32Array, sampleRate: number): number;
  export function spectralBandwidth(mag: Float32Array, sampleRate: number, centroid: number): number;
  export function dominantFrequency(mag: Float32Array, sampleRate: number): number;
  export function estimateF0(frame: Float32Array, sampleRate: number, minHz?: number, maxHz?: number): { hz: number; confidence: number };
  export function chromagram(mag: Float32Array, sampleRate: number, minHz?: number): Float32Array;
  export function dominantPitchClass(chroma: Float32Array): number;
  export function spectralFlux(mag: Float32Array, prevMag: Float32Array | null): number;
}
declare module "@/audio-core/wav.js" {
  export function encodeWav(pcm: Float32Array, sampleRate: number): ArrayBuffer;
  export function wavBlob(pcm: Float32Array, sampleRate: number): Blob;
}
declare module "@/audio-core/timewin.js" {
  export const MIN_WINDOW: number;
  export function fullWindow(): TimeWindow;
  export function zoomWindow(win: TimeWindow, factor: number, focusLocal?: number): TimeWindow;
  export function panWindow(win: TimeWindow, deltaFrac: number): TimeWindow;
  export function localToClip(win: TimeWindow, localFrac: number): number;
  export function clipToLocal(win: TimeWindow, clipFrac: number): number | null;
  export function localToSample(win: TimeWindow, localFrac: number, totalSamples: number): number;
  export function windowToSamples(win: TimeWindow, totalSamples: number): { start: number; end: number };
  export function isFullWindow(win: TimeWindow): boolean;
}
declare module "@/audio-core/audio.js" {
  export function renderComposition(events: BunyiEvent[], notes: BunyiNote[], sampleRate: number, instrumentId: string, playNoteFn: any, volume?: number, tempoScale?: number): Promise<{ pcm: Float32Array; sampleRate: number }>;
  export class Recorder {
    sampleRate: number; recording: boolean; paused: boolean; chunks: Float32Array[];
    onLevel: ((rms: number) => void) | null;
    onChunk: ((chunk: Float32Array, total: number) => void) | null;
    onCap: (() => void) | null;
    start(): Promise<void>; pause(): void; resume(): void; stop(): void;
    totalSamples(): number; elapsedSeconds(): number; getPcm(): Float32Array;
  }
  export class CompositionPlayer {
    play(events: BunyiEvent[], notes: BunyiNote[], sampleRate: number, instrumentId: string, tempoScale: number, volume: number, playNoteFn: any, onEnd: () => void): Promise<void>;
    stop(): void;
  }
}
declare module "@/audio-core/viz.js" {
  export function drawWaveform(c: HTMLCanvasElement, pcm: Float32Array, selection?: { start: number; end: number } | null, win?: TimeWindow): void;
  export function drawSpectrogram(c: HTMLCanvasElement, magMatrix: Float32Array[], sampleRate: number, totalSamples?: number, selection?: { start: number; end: number; freqHz: number; freqConfidence: number } | null, baseline?: boolean, win?: TimeWindow): void;
  export function drawPianoRoll(c: HTMLCanvasElement, events: BunyiEvent[], notes: BunyiNote[], sampleRate: number, totalSamples: number, selectedIdx: number, baseline?: boolean, win?: TimeWindow, colorEncoding?: string): void;
  export function drawFingerprint(c: HTMLCanvasElement, frames: any[], sampleRate: number): void;
  export function drawSoundscapeMap(c: HTMLCanvasElement, summary: SoundscapeSummary, sampleRate: number, totalSamples: number): void;
  export function drawStaff(c: HTMLCanvasElement, events: BunyiEvent[], notes: BunyiNote[], sampleRate: number, instrumentId: string): void;
  export function drawCursorOverlay(c: HTMLCanvasElement, fraction: number): void;
  export function drawOverlay(c: HTMLCanvasElement, brush: { start: number | null; end: number | null } | null, cursorFrac: number | null): void;
  export const PITCH_CLASS_NAMES: string[];
}
declare module "@/audio-core/soundscape.js" {
  export function summarizeSoundscape(frames: any[], sampleRate: number): SoundscapeSummary;
}
declare module "@/audio-core/edits.js" {
  export function applyEdit(note: BunyiNote, op: { type: "delete" } | { type: "nudge"; semitones: number }): BunyiNote;
  export function effectiveNotes(notes: BunyiNote[]): BunyiNote[];
}
declare module "@/audio-core/cursor.js" {
  export function cursorFraction(elapsedSec: number, totalSec: number): number;
  export function cursorX(elapsedSec: number, totalSec: number, widthPx: number): number;
  export function isFinished(elapsedSec: number, totalSec: number): boolean;
}
declare module "@/audio-core/staff.js" {
  export function midiToDiatonicStep(midi: number): number;
  export function midiNeedsAccidental(midi: number): boolean;
  export function staffPosition(midi: number, clef: string): { staffPos: number; needsAccidental: boolean };
  export function clefForInstrument(instrumentId: string): { clef: string; lo: number; hi: number };
  export function quantizeDuration(durationSec: number, bpm?: number): string;
}

declare module "@/audio-core/storage.js" {
  export function listRecordings(): StoredRec[];
  export function saveRecording(rec: StoredRec): boolean;
  export function deleteRecording(id: string): void;
  export function getRecording(id: string): StoredRec | null;
  export function encodePcm(pcm: Float32Array): string;
  export function decodePcm(b64: string): Float32Array;
}
declare module "@/audio-core/midi.js" {
  export function buildMidi(events: BunyiEvent[], notes: BunyiNote[], sampleRate: number, ppq?: number, bpm?: number): Blob;
}
declare module "@/audio-core/basic-pitch.js" {

  export function extractEvents(pcm: Float32Array, sampleRate: number): Promise<BunyiEvent[]>;
  export function notesToEvents(
    notes: Array<{ startTimeSeconds: number; durationSeconds: number; pitchMidi: number; amplitude: number }>,
    pcm: Float32Array,
    sampleRate: number
  ): BunyiEvent[];
}

interface Features { rms: number; dominantHz: number; fundamentalHz: number; pitchConfidence: number; centroidHz: number; bandwidthHz: number; flux: number; chroma?: Float32Array; pitchClass?: number; }
interface BunyiEvent { startSample: number; endSample: number; features: Features; ruleId: string | null; }
interface BunyiNote { midi: number | null; velocity: number; durationSec: number; pitched: boolean; rule: string; userEdited?: boolean; deleted?: boolean; original?: { midi: number | null; velocity: number; durationSec: number; pitched: boolean; rule: string }; }
interface MappingConfig { pitchSource: string; referenceHz: number; transpose: number; scale: string; minPitchConfidence: number; colorEncoding: string; }
interface TimeWindow { start: number; end: number; }
interface StoredRec { id: string; title: string; createdAt: number; sampleRate: number; durationSec: number; eventCount: number; pcm: string; config: MappingConfig; place?: string; userAgent?: string; }
interface SoundscapeSummary {
  loudEvents: Array<{ startSample: number; endSample: number; rms: number }>;
  quietGaps: Array<{ startSample: number; endSample: number }>;
  recurrences: Array<{ aStart: number; aEnd: number; bStart: number; bEnd: number; score: number }>;
  rmsPeak: number; rmsFloor: number;
}
