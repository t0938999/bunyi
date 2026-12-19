



function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));

}


export function summarizeSoundscape(frames, sampleRate) {
  const empty = { loudEvents: [], quietGaps: [], recurrences: [], rmsPeak: 0, rmsFloor: 0 };
  if (!frames || frames.length === 0) return empty;

  const rmsArr = frames.map((f) => f.features.rms);
  const mean = rmsArr.reduce((a, b) => a + b, 0) / rmsArr.length;

  const rmsPeak = Math.max(...rmsArr);

  const rmsFloor = Math.max(mean * 0.35, rmsPeak * 0.08);


  const loudThreshold = Math.max(mean * 1.5, rmsPeak * 0.4);
  const loudEvents = [];
  for (let i = 1; i < frames.length - 1; i++) {
    if (rmsArr[i] >= loudThreshold && rmsArr[i] >= rmsArr[i - 1] && rmsArr[i] > rmsArr[i + 1]) {
      loudEvents.push({ startSample: frames[i].startSample, endSample: frames[i].endSample, rms: rmsArr[i] });
    }
  }


  const quietGaps = [];
  let gapStart = -1;
  for (let i = 0; i < frames.length; i++) {
    const quiet = rmsArr[i] < rmsFloor;
    if (quiet && gapStart < 0) gapStart = i;
    if ((!quiet || i === frames.length - 1) && gapStart >= 0) {
      const endIdx = quiet ? i : i - 1;
      quietGaps.push({ startSample: frames[gapStart].startSample, endSample: frames[endIdx].endSample });
      gapStart = -1;
    }
  }


  const BINS = Math.min(32, frames.length);
  const recurrences = [];
  if (BINS >= 4) {
    const binLen = frames.length / BINS;

    const vecs = [];
    const binSamples = [];
    for (let bnum = 0; bnum < BINS; bnum++) {
      const a = Math.floor(bnum * binLen), b = Math.floor((bnum + 1) * binLen);
      let c = 0, bw = 0, fx = 0, r = 0, cnt = 0;
      for (let i = a; i < b; i++) {
        const f = frames[i].features;
        c += f.centroidHz; bw += f.bandwidthHz; fx += f.flux; r += f.rms; cnt++;
      }
      cnt = Math.max(1, cnt);

      const nyq = sampleRate / 2;

      vecs.push([(c / cnt) / nyq, (bw / cnt) / nyq, Math.min(1, (fx / cnt) / 50), Math.min(1, (r / cnt) * 6)]);

      binSamples.push({ start: frames[a].startSample, end: frames[Math.max(a, b - 1)].endSample });
    }

    const matches = [];
    for (let i = 0; i < BINS; i++) {
      for (let j = i + 2; j < BINS; j++) {
        const score = cosine(vecs[i], vecs[j]);
        if (score > 0.92) matches.push({
          aStart: binSamples[i].start, aEnd: binSamples[i].end,
          bStart: binSamples[j].start, bEnd: binSamples[j].end, score,
        });
      }
    }
    matches.sort((x, y) => y.score - x.score);
    recurrences.push(...matches.slice(0, 6));
  }

  return { loudEvents, quietGaps, recurrences, rmsPeak, rmsFloor };
}
