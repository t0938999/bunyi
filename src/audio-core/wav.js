



export function encodeWav(pcm, sampleRate) {
  const numSamples = pcm.length;
  const bytesPerSample = 2;
  const blockAlign = bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  let off = 0;
  const writeStr = (s) => { for (let i = 0; i < s.length; i++) view.setUint8(off++, s.charCodeAt(i)); };
  const writeU32 = (v) => { view.setUint32(off, v, true); off += 4; };
  const writeU16 = (v) => { view.setUint16(off, v, true); off += 2; };

  writeStr("RIFF");
  writeU32(36 + dataSize);
  writeStr("WAVE");
  writeStr("fmt ");
  writeU32(16);
  writeU16(1);
  writeU16(1);
  writeU32(sampleRate);
  writeU32(byteRate);
  writeU16(blockAlign);
  writeU16(16);
  writeStr("data");
  writeU32(dataSize);

  for (let i = 0; i < numSamples; i++) {
    let s = pcm[i];
    if (s > 1) s = 1; else if (s < -1) s = -1;

    view.setInt16(off, Math.round(s * 32767), true);
    off += 2;
  }
  return buffer;
}


export function wavBlob(pcm, sampleRate) {
  return new Blob([encodeWav(pcm, sampleRate)], { type: "audio/wav" });
}
