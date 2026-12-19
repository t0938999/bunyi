


export const MIN_WINDOW = 0.02;


export function fullWindow() { return { start: 0, end: 1 }; }

function clampWindow(start, end) {
  let s = start, e = end;
  let w = e - s;
  if (w < MIN_WINDOW) { const c = (s + e) / 2; s = c - MIN_WINDOW / 2; e = c + MIN_WINDOW / 2; w = MIN_WINDOW; }

  if (w > 1) { s = 0; e = 1; w = 1; }
  if (s < 0) { e -= s; s = 0; }
  if (e > 1) { s -= (e - 1); e = 1; }
  if (s < 0) s = 0;
  return { start: s, end: e };
}


export function zoomWindow(win, factor, focusLocal = 0.5) {
  const w = win.end - win.start;
  const focusClip = win.start + focusLocal * w;
  let nw = w * factor;
  if (nw < MIN_WINDOW) nw = MIN_WINDOW;
  if (nw > 1) nw = 1;
  const start = focusClip - focusLocal * nw;
  return clampWindow(start, start + nw);
}


export function panWindow(win, deltaFrac) {
  return clampWindow(win.start + deltaFrac, win.end + deltaFrac);
}


export function localToClip(win, localFrac) {
  return win.start + Math.max(0, Math.min(1, localFrac)) * (win.end - win.start);
}


export function clipToLocal(win, clipFrac) {
  const w = win.end - win.start;
  if (w <= 0) return null;
  const local = (clipFrac - win.start) / w;

  if (local < 0 || local > 1) return null;
  return local;
}


export function localToSample(win, localFrac, totalSamples) {
  const s = Math.round(localToClip(win, localFrac) * totalSamples);
  return Math.max(0, Math.min(totalSamples, s));
}


export function windowToSamples(win, totalSamples) {
  const start = Math.max(0, Math.min(totalSamples, Math.round(win.start * totalSamples)));
  const end = Math.max(start, Math.min(totalSamples, Math.round(win.end * totalSamples)));
  return { start, end };
}


export function isFullWindow(win) {
  return win.start <= 1e-9 && win.end >= 1 - 1e-9;
}
