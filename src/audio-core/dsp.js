



export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;

    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {

        const a = i + k, b = i + k + len / 2;

        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr;        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));

  return w;
}


export function magnitudeSpectrum(frame, window) {
  const n = frame.length;
  const re = new Float32Array(n), im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = frame[i] * window[i];
  fft(re, im);
  const half = n / 2;

  const mag = new Float32Array(half);
  for (let i = 0; i < half; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

export function rms(frame) {
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / frame.length);

}

export function spectralCentroid(mag, sampleRate) {
  let num = 0, den = 0;
  const binHz = sampleRate / (mag.length * 2);

  for (let i = 0; i < mag.length; i++) { num += i * binHz * mag[i]; den += mag[i]; }
  return den > 0 ? num / den : 0;

}

export function spectralBandwidth(mag, sampleRate, centroid) {
  let num = 0, den = 0;
  const binHz = sampleRate / (mag.length * 2);

  for (let i = 0; i < mag.length; i++) {
    const f = i * binHz;
    num += (f - centroid) ** 2 * mag[i]; den += mag[i];
  }
  return den > 0 ? Math.sqrt(num / den) : 0;

}

export function dominantFrequency(mag, sampleRate) {
  let max = 0, idx = 0;
  for (let i = 1; i < mag.length; i++) if (mag[i] > max) { max = mag[i]; idx = i; }
  return idx * (sampleRate / (mag.length * 2));

}


export function estimateF0(frame, sampleRate, minHz = 50, maxHz = 2000) {
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / minHz));

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));

  const diff = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < frame.length; i++) {
      const d = frame[i] - frame[i + lag];
      sum += d * d;
    }
    diff[lag] = sum;
  }

  const cmnd = new Float32Array(maxLag + 1);
  cmnd[minLag] = 1;
  let running = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    running += diff[lag];
    cmnd[lag] = running > 0 ? (diff[lag] * (lag - minLag + 1)) / running : 1;

  }
  const threshold = 0.15;
  let best = -1;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (cmnd[lag] < threshold && cmnd[lag] <= cmnd[lag + 1]) { best = lag; break; }
  }
  if (best === -1) {

    let min = Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) if (cmnd[lag] < min) { min = cmnd[lag]; best = lag; }
    const conf = Math.max(0, 1 - min);
    return { hz: best > 0 ? sampleRate / best : 0, confidence: conf };

  }
  const conf = Math.max(0, Math.min(1, 1 - cmnd[best]));
  return { hz: sampleRate / best, confidence: conf };

}


export function chromagram(mag, sampleRate, minHz = 50) {
  const chroma = new Float32Array(12);
  const binHz = sampleRate / (mag.length * 2);

  for (let i = 1; i < mag.length; i++) {
    const f = i * binHz;
    if (f < minHz) continue;

    const midi = Math.round(69 + 12 * Math.log2(f / 440));

    const pc = ((midi % 12) + 12) % 12;
    chroma[pc] += mag[i];
  }
  return chroma;
}


export function dominantPitchClass(chroma) {
  let max = -1, idx = 0;
  for (let i = 0; i < chroma.length; i++) if (chroma[i] > max) { max = chroma[i]; idx = i; }
  return idx;
}


export function spectralFlux(mag, prevMag) {
  if (!prevMag) return 0;
  let s = 0;
  for (let i = 0; i < mag.length; i++) {
    const d = mag[i] - prevMag[i];
    if (d > 0) s += d;
  }
  return s;
}
