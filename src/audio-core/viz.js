
import * as staffLib from "./staff.js";
const INK = "#eceae3", DIM = "#6b7177", TEAL = "#3fb6ad", AMBER = "#e0a24b", GRID = "#2a2f34", BG = "#121518";

function fit(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}


export function drawWaveform(canvas, pcm, selection, win) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!pcm || pcm.length === 0) return;
  const ws = win ? win.start : 0, we = win ? win.end : 1;
  const a0 = Math.floor(ws * pcm.length), a1 = Math.max(a0 + 1, Math.floor(we * pcm.length));
  const visLen = a1 - a0;

  ctx.strokeStyle = TEAL; ctx.lineWidth = 1; ctx.beginPath();
  const mid = h / 2;

  for (let x = 0; x < w; x++) {
    const a = a0 + Math.floor((x / w) * visLen);

    const b = a0 + Math.floor(((x + 1) / w) * visLen);

    let min = 1, max = -1;
    for (let i = a; i < b; i++) { if (pcm[i] < min) min = pcm[i]; if (pcm[i] > max) max = pcm[i]; }
    if (b <= a) { min = max = pcm[a] || 0; }
    ctx.moveTo(x, mid - max * mid * 0.95);
    ctx.lineTo(x, mid - min * mid * 0.95);
  }
  ctx.stroke();
  if (selection) {

    const x0 = ((selection.start - a0) / visLen) * w, x1 = ((selection.end - a0) / visLen) * w;
    ctx.fillStyle = "rgba(224,162,75,.18)"; ctx.fillRect(x0, 0, x1 - x0, h);
    ctx.strokeStyle = AMBER; ctx.strokeRect(x0, 0, x1 - x0, h);
  }
}


let specCache = null, specKey = "";
export function drawSpectrogram(canvas, magMatrix, sampleRate, totalSamples, selection, baseline, win) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!magMatrix || magMatrix.length === 0) return;
  const ws = win ? win.start : 0, we = win ? win.end : 1;
  const colLo = Math.floor(ws * magMatrix.length);
  const colHi = Math.max(colLo + 1, Math.ceil(we * magMatrix.length));
  const visCols = colHi - colLo;
  const key = `${magMatrix.length}x${magMatrix[0].length}@${Math.round(w)}x${Math.round(h)}#${colLo}-${colHi}`;
  if (specKey !== key) {
    const off = document.createElement("canvas");
    off.width = Math.max(1, Math.round(w)); off.height = Math.max(1, Math.round(h));
    const octx = off.getContext("2d");
    const img = octx.createImageData(off.width, off.height);
    const rows = magMatrix[0].length;
    let maxDb = -Infinity;
    for (const col of magMatrix) for (const v of col) { const d = Math.log10(v + 1e-6); if (d > maxDb) maxDb = d; }
    for (let x = 0; x < off.width; x++) {
      const col = magMatrix[colLo + Math.min(visCols - 1, Math.floor((x / off.width) * visCols))];

      for (let y = 0; y < off.height; y++) {
        const bin = Math.floor((1 - y / off.height) * (rows - 1)); // DC at bottom

        const db = Math.log10(col[bin] + 1e-6);
        const t = Math.max(0, Math.min(1, (db - (maxDb - 4)) / 4));

        const [r, g, b] = heat(t);
        const idx = (y * off.width + x) * 4;
        img.data[idx] = r; img.data[idx + 1] = g; img.data[idx + 2] = b; img.data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    specCache = off; specKey = key;
  }
  ctx.drawImage(specCache, 0, 0, w, h);


  if (selection && totalSamples && !baseline) {
    const nyq = sampleRate / 2;

    const vs = ws * totalSamples, ve = we * totalSamples, vlen = Math.max(1, ve - vs);
    const x0 = ((selection.start - vs) / vlen) * w;

    const x1 = ((selection.end - vs) / vlen) * w;

    ctx.fillStyle = "rgba(10,12,14,.55)";
    ctx.fillRect(0, 0, x0, h); ctx.fillRect(x1, 0, w - x1, h);

    ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5; ctx.strokeRect(x0, 0, x1 - x0, h);

    if (selection.freqHz && selection.freqHz > 0) {
      const yC = h - (Math.min(1, selection.freqHz / nyq)) * h;

      const band = Math.max(10, h * 0.06);

      const conf = selection.freqConfidence ?? 0.5;
      ctx.fillStyle = `rgba(224,162,75,${0.16 + conf * 0.22})`;
      ctx.fillRect(x0, yC - band / 2, x1 - x0, band);

      ctx.strokeStyle = AMBER; ctx.setLineDash(conf < 0.5 ? [4, 3] : []);
      ctx.strokeRect(x0, yC - band / 2, x1 - x0, band);

      ctx.setLineDash([]);
      ctx.fillStyle = INK; ctx.font = "10px Inter, sans-serif";
      ctx.fillText(`${Math.round(selection.freqHz)} Hz`, x1 + 4, yC);
    }
  }


  ctx.fillStyle = DIM; ctx.font = "10px Inter, sans-serif";
  ctx.fillText(`${Math.round(sampleRate / 2)} Hz`, 4, 12);
  ctx.fillText("0 Hz", 4, h - 4);
}

function heat(t) {

  if (t < 0.5) { const u = t / 0.5; return [16 + u * 47, 23 + u * 159, 28 + u * 145]; }

  const u = (t - 0.5) / 0.5; return [63 + u * 161, 182 - u * 20, 173 - u * 98];

}


const PITCH_CLASS_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
function pitchClassColor(pc) { return `hsl(${(((pc % 12) + 12) % 12) * 30}, 70%, 58%)`; }

function loudnessColor(velocity) {
  const t = Math.max(0, Math.min(1, velocity / 127));

  const [r, g, b] = heat(0.5 + t * 0.5);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}


export function drawPianoRoll(canvas, events, notes, sampleRate, totalSamples, selectedIdx, baseline, win, colorEncoding) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!events || events.length === 0) return;
  const ws = win ? win.start : 0, we = win ? win.end : 1;
  const vs = ws * totalSamples, ve = we * totalSamples, vlen = Math.max(1, ve - vs);
  const enc = (!baseline && colorEncoding) || "default";

  const pitched = notes.filter((n) => n.pitched && n.midi != null && !n.deleted).map((n) => n.midi);
  const lo = pitched.length ? Math.min(...pitched) - 2 : 48;
  const hi = pitched.length ? Math.max(...pitched) + 2 : 72;
  const span = Math.max(1, hi - lo);

  ctx.strokeStyle = GRID; ctx.lineWidth = 1;
  for (let m = lo; m <= hi; m++) {
    const y = h - ((m - lo) / span) * h;

    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  for (let i = 0; i < events.length; i++) {
    const e = events[i], n = notes[i];
    const x0 = ((e.startSample - vs) / vlen) * w;

    const x1 = ((e.endSample - vs) / vlen) * w;

    const barW = Math.max(3, x1 - x0);
    const isSel = !baseline && i === selectedIdx;

    if (n.deleted) {

      if (n.midi != null) {
        const y = h - ((n.midi - lo) / span) * h;

        ctx.strokeStyle = "rgba(199,69,44,.55)"; ctx.setLineDash([3, 2]); ctx.lineWidth = 1;
        ctx.strokeRect(x0, y - 5, barW, 10); ctx.setLineDash([]);
      }
      continue;
    }

    if (baseline) {

      if (n.pitched && n.midi != null) {
        const y = h - ((n.midi - lo) / span) * h;

        ctx.fillStyle = TEAL; ctx.globalAlpha = 1;
        ctx.fillRect(x0, y - 5, barW, 10);
        ctx.globalAlpha = 1;
      }
      continue;
    }

    if (n.pitched && n.midi != null) {
      const y = h - ((n.midi - lo) / span) * h;

      const conf = e.features ? (e.features.pitchConfidence ?? 1) : 1;

      let fill;
      if (isSel) fill = AMBER;
      else if (enc === "pitch-class") fill = pitchClassColor(((n.midi % 12) + 12) % 12);
      else if (enc === "loudness") fill = loudnessColor(n.velocity);
      else fill = TEAL;
      ctx.fillStyle = fill;

      ctx.globalAlpha = (0.3 + (n.velocity / 127) * 0.6) * (0.35 + conf * 0.65);

      ctx.fillRect(x0, y - 5, barW, 10);
      ctx.globalAlpha = 1;
      if (conf < 0.5) {
        ctx.strokeStyle = isSel ? AMBER : "rgba(154,160,166,.8)";
        ctx.setLineDash([3, 2]); ctx.lineWidth = 1;
        ctx.strokeRect(x0, y - 5, barW, 10); ctx.setLineDash([]);
      }
      if (n.userEdited) {
        ctx.strokeStyle = AMBER; ctx.setLineDash([2, 2]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x0, y - 8); ctx.lineTo(x0 + barW, y - 8); ctx.stroke(); ctx.setLineDash([]);
      }
    } else {

      ctx.fillStyle = isSel ? "rgba(224,162,75,.5)" : "rgba(154,160,166,.35)";
      ctx.fillRect(x0, h * 0.35, barW, h * 0.3);
      ctx.strokeStyle = DIM;
      for (let x = x0; x < x1; x += 4) { ctx.beginPath(); ctx.moveTo(x, h * 0.35); ctx.lineTo(x - 6, h * 0.65); ctx.stroke(); }
    }
  }


  if (enc === "pitch-class") {
    ctx.font = "9px Inter, sans-serif";
    const sw = Math.min(14, (w - 16) / 12);

    for (let pc = 0; pc < 12; pc++) {
      const x = 8 + pc * sw;
      ctx.fillStyle = pitchClassColor(pc); ctx.fillRect(x, h - 12, sw - 2, 6);
    }
    ctx.fillStyle = DIM; ctx.fillText("colour = pitch class (C…B)", 8, h - 15);
  } else if (enc === "loudness") {
    ctx.font = "9px Inter, sans-serif";
    const grad = ctx.createLinearGradient(8, 0, 8 + 120, 0);
    grad.addColorStop(0, loudnessColor(0)); grad.addColorStop(1, loudnessColor(127));
    ctx.fillStyle = grad; ctx.fillRect(8, h - 12, 120, 6);
    ctx.fillStyle = DIM; ctx.fillText("colour = loudness (soft → loud)", 8, h - 15);
  }
}

export { PITCH_CLASS_NAMES };


export function drawSoundscapeMap(canvas, summary, sampleRate, totalSamples) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!summary || !totalSamples) return;
  const xOf = (s) => (s / totalSamples) * w;

  const lane = h * 0.62;


  ctx.strokeStyle = GRID; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, lane); ctx.lineTo(w, lane); ctx.stroke();


  ctx.fillStyle = "rgba(107,113,119,.22)";
  for (const g of summary.quietGaps) {
    const x0 = xOf(g.startSample), x1 = xOf(g.endSample);
    ctx.fillRect(x0, lane - h * 0.22, Math.max(1, x1 - x0), h * 0.44);
  }


  ctx.strokeStyle = "rgba(63,182,173,.7)"; ctx.lineWidth = 1.5;
  for (const r of summary.recurrences) {
    const xa = (xOf(r.aStart) + xOf(r.aEnd)) / 2;

    const xb = (xOf(r.bStart) + xOf(r.bEnd)) / 2;

    const top = lane - h * 0.3;
    ctx.beginPath();
    ctx.moveTo(xa, lane);
    ctx.quadraticCurveTo((xa + xb) / 2, top, xb, lane);

    ctx.stroke();
  }


  const maxRms = summary.rmsPeak || 1;
  ctx.strokeStyle = AMBER; ctx.lineWidth = 2;
  for (const e of summary.loudEvents) {
    const x = xOf(e.startSample);
    const mag = Math.min(1, e.rms / maxRms);

    ctx.beginPath(); ctx.moveTo(x, lane); ctx.lineTo(x, lane - h * 0.3 * mag); ctx.stroke();
  }


  ctx.font = "10px Inter, sans-serif"; const ly = h - 8;
  ctx.fillStyle = AMBER; ctx.fillRect(8, ly - 7, 10, 3); ctx.fillStyle = DIM; ctx.fillText("loud event", 22, ly);
  ctx.fillStyle = "rgba(107,113,119,.5)"; ctx.fillRect(100, ly - 8, 12, 8); ctx.fillStyle = DIM; ctx.fillText("quiet", 116, ly);
  ctx.strokeStyle = TEAL; ctx.beginPath(); ctx.moveTo(160, ly - 3); ctx.quadraticCurveTo(172, ly - 10, 184, ly - 3); ctx.stroke();
  ctx.fillStyle = DIM; ctx.fillText("repeat", 190, ly);
}


export function drawStaff(canvas, events, notes, sampleRate, instrumentId) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!events || events.length === 0) return;
  const { clef } = staffLib.clefForInstrument(instrumentId);

  const left = 52, right = w - 16;
  const lineGap = 11;
  const halfStep = lineGap / 2;       // one staff position = half a line gap



  const pitched = [];
  for (let i = 0; i < events.length; i++) {
    const nt = notes[i];
    if (nt.deleted || !nt.pitched || nt.midi == null) continue;
    pitched.push(staffLib.staffPosition(nt.midi, clef));
  }

  let shift = 0;
  if (pitched.length) {
    const ps = pitched.map((p) => p.staffPos).sort((a, b) => a - b);
    const median = ps[Math.floor(ps.length / 2)];

    shift = Math.round((median - 4) / 2) * 2;   // keep shift on even (line) steps; 4 = middle line

  }

  const staffMidY = h * 0.52;
  const bottomY = staffMidY + 2 * lineGap;
  const yForStaffPos = (pos) => bottomY - (pos - shift) * halfStep;


  ctx.strokeStyle = GRID; ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const y = yForStaffPos(shift + i * 2);
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
  }

  ctx.fillStyle = TEAL; ctx.font = "italic 13px Inter, sans-serif";
  ctx.fillText(clef === "bass" ? "bass 𝄢" : "treble 𝄞", 8, yForStaffPos(shift + 4) + 4);


  const totalSamples = events.length ? events[events.length - 1].endSample : 1;
  const span = right - left;
  const headW = 5.2;
  const xForSample = (s) => left + headW + (Math.max(0, Math.min(1, s / totalSamples))) * (span - 2 * headW);


  for (let i = 0; i < events.length; i++) {
    const note = notes[i];
    if (note.deleted) continue;
    const cx = xForSample(events[i].startSample);

    if (!note.pitched || note.midi == null) {

      const my = yForStaffPos(shift + 4);
      ctx.strokeStyle = DIM; ctx.lineWidth = 1;
      for (let d = -3; d <= 3; d += 3) { ctx.beginPath(); ctx.moveTo(cx - 3.5, my + d); ctx.lineTo(cx + 3.5, my + d - 2.5); ctx.stroke(); }
      continue;
    }

    const { staffPos, needsAccidental } = staffLib.staffPosition(note.midi, clef);
    const y = yForStaffPos(staffPos);
    const color = note.userEdited ? AMBER : TEAL;


    ctx.strokeStyle = GRID; ctx.lineWidth = 1;
    const lo = shift, hi = shift + 8;
    if (staffPos < lo) for (let p = lo - 2; p >= staffPos; p -= 2) { const ly = yForStaffPos(p); ctx.beginPath(); ctx.moveTo(cx - 8, ly); ctx.lineTo(cx + 8, ly); ctx.stroke(); }
    if (staffPos > hi) for (let p = hi + 2; p <= staffPos; p += 2) { const ly = yForStaffPos(p); ctx.beginPath(); ctx.moveTo(cx - 8, ly); ctx.lineTo(cx + 8, ly); ctx.stroke(); }


    if (needsAccidental) { ctx.fillStyle = DIM; ctx.font = "10px Inter, sans-serif"; ctx.fillText("♯", cx - 13, y + 3.5); }


    ctx.fillStyle = color;
    ctx.beginPath(); ctx.ellipse(cx, y, headW, 3.8, -0.3, 0, Math.PI * 2); ctx.fill();


    ctx.strokeStyle = color; ctx.lineWidth = 1.3;
    const stemUp = staffPos <= shift + 4;
    if (stemUp) { ctx.beginPath(); ctx.moveTo(cx + headW - 0.6, y); ctx.lineTo(cx + headW - 0.6, y - 20); ctx.stroke(); }
    else        { ctx.beginPath(); ctx.moveTo(cx - headW + 0.6, y); ctx.lineTo(cx - headW + 0.6, y + 20); ctx.stroke(); }
  }
}


export function drawCursorOverlay(canvas, fraction) {
  const { ctx, w, h } = fit(canvas);
  ctx.clearRect(0, 0, w, h);
  if (fraction == null || fraction < 0) return;
  const x = Math.max(0, Math.min(1, fraction)) * w;
  ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
}


export function drawOverlay(canvas, brush, cursorFrac) {
  const { ctx, w, h } = fit(canvas);
  ctx.clearRect(0, 0, w, h);
  if (brush && brush.start != null && brush.end != null) {
    const x0 = Math.max(0, Math.min(1, brush.start)) * w;
    const x1 = Math.max(0, Math.min(1, brush.end)) * w;
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    ctx.fillStyle = "rgba(63,182,173,.16)"; ctx.fillRect(lo, 0, hi - lo, h);
    ctx.strokeStyle = TEAL; ctx.lineWidth = 1; ctx.strokeRect(lo, 0, hi - lo, h);
  }
  if (cursorFrac != null && cursorFrac >= 0) {
    const x = Math.max(0, Math.min(1, cursorFrac)) * w;
    ctx.strokeStyle = AMBER; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
}


export function drawFingerprint(canvas, frames, sampleRate) {
  const { ctx, w, h } = fit(canvas);
  ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
  if (!frames || frames.length === 0) return;
  const cx = w * 0.28, cy = h / 2, R = Math.min(w * 0.22, h * 0.4);

  const slices = 48;
  for (let s = 0; s < slices; s++) {
    const fi = Math.floor((s / slices) * frames.length);

    const f = frames[fi].features;
    const norm = Math.min(1, f.centroidHz / (sampleRate / 2));
    const a = (s / slices) * Math.PI * 2 - Math.PI / 2;
    const rr = R * (0.4 + norm * 0.6);
    const [r, g, b] = heat(Math.min(1, f.rms * 6));
    ctx.strokeStyle = `rgb(${r|0},${g|0},${b|0})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.35, cy + Math.sin(a) * R * 0.35);
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); ctx.stroke();
  }

  const avg = (k) => frames.reduce((s, f) => s + f.features[k], 0) / frames.length;

  const bars = [
    ["Energy", Math.min(1, avg("rms") * 6)],
    ["Brightness", Math.min(1, avg("centroidHz") / (sampleRate / 2))],
    ["Texture", Math.min(1, avg("bandwidthHz") / (sampleRate / 4))],
    ["Density", Math.min(1, avg("flux") / 50)],

  ];
  const bx = w * 0.56, bw = w * 0.38;
  ctx.font = "11px Inter, sans-serif";
  bars.forEach((bar, i) => {
    const y = h * 0.2 + i * (h * 0.18);
    ctx.fillStyle = DIM; ctx.fillText(bar[0], bx, y - 4);
    ctx.fillStyle = GRID; ctx.fillRect(bx, y, bw, 8);
    ctx.fillStyle = TEAL; ctx.fillRect(bx, y, bw * bar[1], 8);
  });
}
