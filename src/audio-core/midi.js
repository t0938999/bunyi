
function vlq(n) {
  const bytes = [n & 0x7f]; n >>= 7;
  while (n > 0) { bytes.unshift((n & 0x7f) | 0x80); n >>= 7; }
  return bytes;
}

export function buildMidi(events, notes, sampleRate, ppq = 480, bpm = 120) {
  const track = [];
  const secToTicks = (sec) => Math.round((sec * bpm / 60) * ppq);

  const mpqn = Math.round(60000000 / bpm);

  track.push(...vlq(0), 0xff, 0x51, 0x03, (mpqn >> 16) & 0xff, (mpqn >> 8) & 0xff, mpqn & 0xff);

  const list = [];
  for (let i = 0; i < events.length; i++) {
    const n = notes[i];
    if (!n.pitched || n.midi == null) continue;
    const onTick = secToTicks(events[i].startSample / sampleRate);

    const offTick = onTick + Math.max(1, secToTicks(n.durationSec));
    list.push({ tick: onTick, on: true, midi: n.midi, vel: n.velocity });
    list.push({ tick: offTick, on: false, midi: n.midi, vel: 0 });
  }
  list.sort((a, b) => a.tick - b.tick || (a.on ? 1 : -1));
  let prev = 0;
  for (const ev of list) {
    track.push(...vlq(ev.tick - prev), ev.on ? 0x90 : 0x80, ev.midi & 0x7f, ev.vel & 0x7f);
    prev = ev.tick;
  }
  track.push(...vlq(0), 0xff, 0x2f, 0x00);

  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (ppq >> 8) & 0xff, ppq & 0xff];
  const tlen = track.length;
  const trkHead = [0x4d, 0x54, 0x72, 0x6b, (tlen >> 24) & 0xff, (tlen >> 16) & 0xff, (tlen >> 8) & 0xff, tlen & 0xff];
  return new Blob([new Uint8Array([...header, ...trkHead, ...track])], { type: "audio/midi" });
}
