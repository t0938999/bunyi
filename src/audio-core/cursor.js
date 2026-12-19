



export function cursorFraction(elapsedSec, totalSec) {
  if (!(totalSec > 0)) return 0;
  const t = Math.max(0, elapsedSec);
  return Math.max(0, Math.min(1, t / totalSec));

}


export function cursorX(elapsedSec, totalSec, widthPx) {
  return cursorFraction(elapsedSec, totalSec) * widthPx;
}


export function isFinished(elapsedSec, totalSec) {
  return elapsedSec >= totalSec;
}
