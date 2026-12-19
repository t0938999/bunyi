
const KEY = "bunyi.recordings.v1";

export function listRecordings() {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}

export function saveRecording(rec) {
  const all = listRecordings();
  const existing = all.findIndex((r) => r.id === rec.id);
  if (existing >= 0) all[existing] = rec; else all.unshift(rec);
  try { localStorage.setItem(KEY, JSON.stringify(all)); return true; }
  catch (e) { console.warn("save failed", e); return false; }
}

export function deleteRecording(id) {
  const all = listRecordings().filter((r) => r.id !== id);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function getRecording(id) {
  return listRecordings().find((r) => r.id === id) || null;
}

export function encodePcm(pcm) {
  const i16 = new Int16Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  let bin = "";
  const bytes = new Uint8Array(i16.buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function decodePcm(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const i16 = new Int16Array(bytes.buffer);
  const f32 = new Float32Array(i16.length);
  for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000;

  return f32;
}
