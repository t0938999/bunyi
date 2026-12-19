



export function applyEdit(note, op) {

  const original = note.original || {
    midi: note.midi,
    velocity: note.velocity,
    durationSec: note.durationSec,
    pitched: note.pitched,
    rule: note.rule,
  };
  const next = { ...note, userEdited: true, original };

  if (op.type === "delete") {
    next.deleted = true;
    return next;
  }
  if (op.type === "nudge") {

    if (next.midi == null || !next.pitched) return next;
    const semis = op.semitones || 0;
    next.midi = Math.max(0, Math.min(127, next.midi + semis));
    return next;
  }
  return next;
}


export function effectiveNotes(notes) {
  return notes.filter((n) => !n || !n.deleted);
}
