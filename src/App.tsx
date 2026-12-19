import { useEffect, useRef, useState, useCallback } from "react"
import { GlassButton, GlassCard, GlassTabs, GlassLayer } from "@/components/liquid-glass"
import * as analysis from "@/audio-core/analysis.js"
import * as mapping from "@/audio-core/mapping.js"
import * as viz from "@/audio-core/viz.js"
import * as soundscape from "@/audio-core/soundscape.js"
import * as edits from "@/audio-core/edits.js"
import * as cursor from "@/audio-core/cursor.js"
import * as staffLib from "@/audio-core/staff.js"
import * as basicPitch from "@/audio-core/basic-pitch.js"
import { INSTRUMENTS, playNote } from "@/audio-core/instruments.js"
import { Recorder, CompositionPlayer, renderComposition } from "@/audio-core/audio.js"
import * as storage from "@/audio-core/storage.js"
import { buildMidi } from "@/audio-core/midi.js"
import { wavBlob } from "@/audio-core/wav.js"
import * as timewin from "@/audio-core/timewin.js"
import "./bunyi.css"



type Screen = "home" | "record" | "results" | "library" | "instruments" | "about"

export default function App() {
  const [screen, setScreen] = useState<Screen>("home")
  const [status, setStatus] = useState("Ready")
  const [elapsed, setElapsed] = useState(0)
  const [recState, setRecState] = useState<"idle" | "recording" | "paused">("idle")
  const [instrument, setInstrument] = useState("piano")
  const [title, setTitle] = useState("Recording")
  const [selected, setSelected] = useState(-1)
  const [config, setConfig] = useState<MappingConfig>({ ...mapping.DEFAULT_CONFIG })
  const [recent, setRecent] = useState<StoredRec[]>([])
  const [playing, setPlaying] = useState(false)
  const [orbRecording, setOrbRecording] = useState(false)
  const [section, setSection] = useState<"listen" | "play" | "experiment">("listen")
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number; scale: number; hue: number }[]>([])
  const rippleThrottle = useRef(0)

  const [place, setPlace] = useState("")
  const [replaying, setReplaying] = useState(false)
  const [live, setLive] = useState("")
  const [editTick, setEditTick] = useState(0)
  const [backend, setBackend] = useState<"dsp" | "basic-pitch">("dsp")
  const [backendBusy, setBackendBusy] = useState(false)

  const [viewWin, setViewWin] = useState<TimeWindow>(timewin.fullWindow())
  const [brush, setBrush] = useState<{ start: number; end: number } | null>(null)
  const [brushPlaying, setBrushPlaying] = useState(false)
  const [exporting, setExporting] = useState(false)


  function emitRipple(scale: number, hue: number) {
    const id = performance.now() + Math.random()
    setRipples((rs) => [...rs.slice(-10), { id, x: 0, y: 0, scale, hue }])
    setTimeout(() => setRipples((rs) => rs.filter((r) => r.id !== id)), 1600)
  }


  function pressRipple(_e?: React.PointerEvent<HTMLButtonElement>) {
    emitRipple(1.9, 170)
  }


  const orbHeld = useRef(false)
  const orbStarting = useRef(false)

  async function beginOrbRecord() {
    if (orbHeld.current || orbStarting.current || orbRecording) return
    orbHeld.current = true
    orbStarting.current = true
    pressRipple()
    try {
      setStatus("Requesting microphone…")

      rec.current.onLevel = (rms: number) => {
        const now = performance.now()
        if (now - rippleThrottle.current < 90) return
        rippleThrottle.current = now
        const last = rec.current.chunks[rec.current.chunks.length - 1]
        const bright = last ? zeroCrossRate(last) : 0
        const scale = 1.8 + Math.min(1, rms * 7) * 2.6
        const hue = 150 + Math.min(1, bright * 3) * 120
        if (rms > 0.012) emitRipple(scale, hue)
      }
      rec.current.onCap = () => { orbHeld.current = false; finishRecording(); setOrbRecording(false) }
      await rec.current.start()
      data.current.sampleRate = rec.current.sampleRate

      if (!orbHeld.current) { rec.current.stop(); setStatus("Released before recording started"); return }
      setOrbRecording(true)
      setStatus("Recording"); setLive("Recording — release to stop.")
      const t = setInterval(() => setElapsed(rec.current.elapsedSeconds()), 100)
      ;(rec.current as any)._t = t
    } catch {
      orbHeld.current = false
      setStatus("Microphone denied or unavailable"); setOrbRecording(false)
    } finally {
      orbStarting.current = false
    }
  }

  function endOrbRecord() {
    if (!orbHeld.current) return
    orbHeld.current = false

    if (rec.current.recording) { finishRecording(); setOrbRecording(false) }
  }


  function onOrbKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); beginOrbRecord() }
  }
  function onOrbKeyUp(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); endOrbRecord() }
  }

  const rec = useRef(new Recorder())
  const player = useRef(new CompositionPlayer())
  const data = useRef<{ pcm: Float32Array | null; sampleRate: number; frames: any[]; magMatrix: Float32Array[]; events: BunyiEvent[]; notes: BunyiNote[]; id: string | null; soundscape: SoundscapeSummary | null }>(
    { pcm: null, sampleRate: 44100, frames: [], magMatrix: [], events: [], notes: [], id: null, soundscape: null }
  )
  const liveWave = useRef<HTMLCanvasElement>(null)
  const resWave = useRef<HTMLCanvasElement>(null)
  const resSpec = useRef<HTMLCanvasElement>(null)
  const resRoll = useRef<HTMLCanvasElement>(null)
  const resFp = useRef<HTMLCanvasElement>(null)
  const resSoundscape = useRef<HTMLCanvasElement>(null)
  const resStaff = useRef<HTMLCanvasElement>(null)

  const curWave = useRef<HTMLCanvasElement>(null)
  const curSpec = useRef<HTMLCanvasElement>(null)
  const curRoll = useRef<HTMLCanvasElement>(null)

  const replayCtx = useRef<AudioContext | null>(null)
  const replaySrc = useRef<AudioBufferSourceNode | null>(null)
  const replayStart = useRef(0)
  const replayRaf = useRef(0)

  const pendingConfig = useRef<MappingConfig | null>(null)


  useEffect(() => {
    const h = window.location.hash
    if (h && h.includes("m=")) {
      try { pendingConfig.current = mapping.deserializeConfig(h) } catch {  }
    }

  }, [])

  useEffect(() => { setRecent(storage.listRecordings()) }, [screen])

  const redraw = useCallback(() => {
    const d = data.current
    if (!d.pcm) return

    let sel: { start: number; end: number } | null = null
    let specSel: { start: number; end: number; freqHz: number; freqConfidence: number } | null = null
    if (selected >= 0) {
      const e = d.events[selected], f = e.features
      sel = { start: e.startSample, end: e.endSample }

      const freqHz = f.pitchConfidence >= 0.35 ? f.fundamentalHz : f.dominantHz
      specSel = { start: e.startSample, end: e.endSample, freqHz, freqConfidence: f.pitchConfidence }
    }
    if (resWave.current) viz.drawWaveform(resWave.current, d.pcm, sel, viewWin)
    if (resSpec.current) viz.drawSpectrogram(resSpec.current, d.magMatrix, d.sampleRate, d.pcm.length, specSel, false, viewWin)
    if (resRoll.current) viz.drawPianoRoll(resRoll.current, d.events, d.notes, d.sampleRate, d.pcm.length, selected, false, viewWin, config.colorEncoding)
    if (resFp.current) viz.drawFingerprint(resFp.current, d.frames, d.sampleRate)

    if (resSoundscape.current && d.soundscape) viz.drawSoundscapeMap(resSoundscape.current, d.soundscape, d.sampleRate, d.pcm.length)

    if (resStaff.current) viz.drawStaff(resStaff.current, d.events, d.notes, d.sampleRate, instrument)

    drawBrushOverlays()
  }, [selected, instrument, editTick, viewWin, config.colorEncoding, brush])

  useEffect(() => {
    if (screen === "results" && (section === "listen" || section === "experiment" || section === "play")) requestAnimationFrame(redraw)
  }, [screen, section, redraw, config])


  const editsMap = useRef<Record<number, Array<{ type: "delete" } | { type: "nudge"; semitones: number }>>>({})

  function applyEditsToNotes(notes: BunyiNote[]): BunyiNote[] {
    const map = editsMap.current
    return notes.map((n, i) => {
      const ops = map[i]
      if (!ops || !ops.length) return n
      let cur = n
      for (const op of ops) cur = edits.applyEdit(cur, op)
      return cur
    })
  }

  function reinterpret(cfg: MappingConfig) {
    const d = data.current
    d.notes = applyEditsToNotes(mapping.interpretAll(d.events, cfg, d.sampleRate))
    requestAnimationFrame(redraw)
  }

  function loadPcm(pcm: Float32Array, sampleRate: number, name: string, cfg = { ...mapping.DEFAULT_CONFIG }) {

    if (pendingConfig.current) { cfg = pendingConfig.current; pendingConfig.current = null }
    const a = analysis.analyze(pcm, sampleRate)
    const onsets = analysis.detectOnsets(a.frames)
    const events = analysis.generateEvents(a.frames, onsets, sampleRate)
    const notes = mapping.interpretAll(events, cfg, sampleRate)
    const summary = soundscape.summarizeSoundscape(a.frames, sampleRate)
    editsMap.current = {}
    data.current = { pcm, sampleRate, frames: a.frames, magMatrix: a.magMatrix, events, notes, id: null, soundscape: summary }
    setConfig(cfg); setTitle(name); setSelected(-1); setSection("listen"); setBackend("dsp")
    setViewWin(timewin.fullWindow()); setBrush(null)
  }


  async function switchBackend(next: "dsp" | "basic-pitch") {
    const d = data.current
    if (!d.pcm || backendBusy) return
    setBackend(next)
    if (next === "dsp") {
      const onsets = analysis.detectOnsets(d.frames)
      d.events = analysis.generateEvents(d.frames, onsets, d.sampleRate)
      editsMap.current = {}
      d.notes = applyEditsToNotes(mapping.interpretAll(d.events, config, d.sampleRate))
      setSelected(-1); setLive("Note extraction: BUNYI own-DSP (default).")
      requestAnimationFrame(redraw)
      return
    }

    setBackendBusy(true); setStatus("Loading Basic Pitch model..."); setLive("Loading the Basic Pitch model. This may take a moment.")
    try {
      const events = await basicPitch.extractEvents(d.pcm, d.sampleRate)
      d.events = events
      editsMap.current = {}
      d.notes = applyEditsToNotes(mapping.interpretAll(d.events, config, d.sampleRate))
      setSelected(-1); setStatus("Basic Pitch extraction ready")
      setLive(`Note extraction: Basic Pitch. ${events.length} notes.`)
      requestAnimationFrame(redraw)
    } catch (err) {

      setBackend("dsp")
      const onsets = analysis.detectOnsets(d.frames)
      d.events = analysis.generateEvents(d.frames, onsets, d.sampleRate)
      editsMap.current = {}
      d.notes = applyEditsToNotes(mapping.interpretAll(d.events, config, d.sampleRate))
      setSelected(-1)
      setStatus("Basic Pitch unavailable; using own-DSP")
      setLive("Basic Pitch could not load here; reverted to BUNYI own-DSP extraction.")
      requestAnimationFrame(redraw)

      console.warn("Basic Pitch backend failed, degraded to own-DSP:", (err as Error)?.message)
    } finally {
      setBackendBusy(false)
    }
  }

  async function startRecording() {
    try {
      setStatus("Requesting microphone…")
      rec.current.onLevel = () => { if (liveWave.current) viz.drawWaveform(liveWave.current, rec.current.getPcm()) }
      rec.current.onCap = () => finishRecording()
      await rec.current.start()
      data.current.sampleRate = rec.current.sampleRate
      setStatus("Recording"); setRecState("recording"); setLive("Recording started.")
      const t = setInterval(() => setElapsed(rec.current.elapsedSeconds()), 100)
      ;(rec.current as any)._t = t
    } catch {
      setStatus("Microphone denied or unavailable"); setRecState("idle")
    }
  }
  function stopTimers() { clearInterval((rec.current as any)._t) }
  function finishRecording() {
    rec.current.stop(); stopTimers()
    const pcm = rec.current.getPcm()
    setRecState("idle")
    if (pcm.length < rec.current.sampleRate * 0.3) { setStatus("Too short — try again"); setLive("Recording too short."); return }
    setLive("Recording stopped. Analysis ready.")
    loadPcm(pcm, rec.current.sampleRate, "Recording " + new Date().toLocaleTimeString())
    setScreen("results")
  }

  function leaveRecord() { orbHeld.current = false; if (rec.current.recording) { rec.current.stop(); stopTimers(); setRecState("idle"); setOrbRecording(false) } }
  function go(s: Screen) { if (s !== "record") leaveRecord(); if (replaying) stopReplay(); setScreen(s) }

  function onRollClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const d = data.current; if (!d.pcm || !d.events.length) return
    const r = (e.target as HTMLCanvasElement).getBoundingClientRect()

    const localFrac = (e.clientX - r.left) / r.width

    const x = timewin.localToSample(viewWin, localFrac, d.pcm.length)
    let hit = -1
    for (let i = 0; i < d.events.length; i++) if (x >= d.events[i].startSample && x <= d.events[i].endSample) { hit = i; break }
    setSelected(hit)
  }


  const scrubCursor = useRef<number>(-1)
  function drawBrushOverlays() {

    if (replayCtx.current) return
    const b = brushForOverlay()
    const cur = scrubCursor.current >= 0 ? timewin.clipToLocal(viewWin, scrubCursor.current) : null
    if (curWave.current) viz.drawOverlay(curWave.current, b, cur)
    if (curSpec.current) viz.drawOverlay(curSpec.current, b, cur)
    if (curRoll.current) viz.drawOverlay(curRoll.current, b, cur)
  }

  function zoom(factor: number) {
    setViewWin((w) => timewin.zoomWindow(w, factor, 0.5))
  }
  function resetZoom() { setViewWin(timewin.fullWindow()); setLive("Zoom reset to the whole recording.") }


  const dragStart = useRef<number | null>(null)
  function axisLocalFrac(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect()
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))

  }
  function onAxisPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = data.current; if (!d.pcm) return
    ;(e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId)
    const clip = timewin.localToClip(viewWin, axisLocalFrac(e))
    dragStart.current = clip
    scrubCursor.current = clip
    setBrush(null)
    drawBrushOverlays()
  }
  function onAxisPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = data.current; if (!d.pcm || dragStart.current == null) return
    const clip = timewin.localToClip(viewWin, axisLocalFrac(e))
    scrubCursor.current = clip
    const span = Math.abs(clip - dragStart.current)
    if (span > 0.004) {
      const a = Math.min(dragStart.current, clip), b = Math.max(dragStart.current, clip)
      setBrush({ start: Math.round(a * d.pcm.length), end: Math.round(b * d.pcm.length) })
    } else {
      drawBrushOverlays()
    }
  }
  function onAxisPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    const d = data.current
    try { (e.currentTarget as HTMLCanvasElement).releasePointerCapture(e.pointerId) } catch {  }
    if (dragStart.current == null || !d.pcm) { dragStart.current = null; return }
    const clip = timewin.localToClip(viewWin, axisLocalFrac(e))
    const span = Math.abs(clip - dragStart.current)
    if (span <= 0.004) {

      setBrush(null)
      seekReplay(clip)
      setLive(`Scrubbed to ${(clip * (d.pcm.length / d.sampleRate)).toFixed(2)} s.`)
    } else {
      setLive("Region selected — use Play selection to hear just this interval.")
    }
    dragStart.current = null
    scrubCursor.current = -1
    drawBrushOverlays()
  }


  function playBrush() {
    const d = data.current; if (!brush || !d.pcm) return
    const seg = d.pcm.subarray(brush.start, brush.end)
    if (seg.length < 2) return
    const ctx = new AudioContext()
    const buf = ctx.createBuffer(1, seg.length, d.sampleRate)
    buf.copyToChannel(seg, 0)
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination)
    setBrushPlaying(true)
    src.onended = () => { setBrushPlaying(false); try { ctx.close() } catch {  } }
    src.start()
    setLive("Playing the selected region of the original recording.")
  }
  function clearBrush() { setBrush(null); setLive("Region selection cleared.") }


  function effectivePair() {
    const d = data.current
    const ev: BunyiEvent[] = [], nt: BunyiNote[] = []
    for (let i = 0; i < d.events.length; i++) { if (d.notes[i] && d.notes[i].deleted) continue; ev.push(d.events[i]); nt.push(d.notes[i]) }
    return { ev, nt }
  }

  function playComposition() {
    const d = data.current; if (!d.events.length) return
    const { ev, nt } = effectivePair()
    setPlaying(true)
    player.current.play(ev, nt, d.sampleRate, instrument, 1, 0.8, playNote, () => setPlaying(false))
  }
  function playSegment() {
    const d = data.current; if (selected < 0 || !d.pcm) return
    const e = d.events[selected]
    const ctx = new AudioContext()
    const seg = d.pcm.subarray(e.startSample, e.endSample)
    const buf = ctx.createBuffer(1, seg.length, d.sampleRate)
    buf.copyToChannel(seg, 0)
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start()
    src.onended = () => ctx.close()
  }

  function saveRec() {
    const d = data.current; if (!d.pcm) return
    const id = d.id || "rec_" + Date.now()

    const ok = storage.saveRecording({
      id, title, createdAt: Date.now(), sampleRate: d.sampleRate,
      durationSec: d.pcm.length / d.sampleRate, eventCount: d.events.length,

      pcm: storage.encodePcm(d.pcm), config,
      place: place.trim() || undefined,
      userAgent: navigator.userAgent,
    })
    d.id = id
    setStatus(ok ? "Saved" : "Save failed")
    setRecent(storage.listRecordings())
  }
  function exportMidi() {
    const d = data.current; if (!d.events.length) return
    const { ev, nt } = effectivePair()
    try {
      const url = URL.createObjectURL(buildMidi(ev, nt, d.sampleRate))
      const a = document.createElement("a"); a.href = url; a.download = title + ".mid"; a.click()
      URL.revokeObjectURL(url)
    } catch (err) { alert("MIDI export failed: " + (err as Error).message) }
  }

  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a"); a.href = url; a.download = filename; a.click()
    URL.revokeObjectURL(url)
  }

  async function exportCompositionAudio() {
    const d = data.current; if (!d.events.length || exporting) return
    const { ev, nt } = effectivePair()
    setExporting(true); setStatus("Rendering audio…"); setLive("Rendering the composition to a WAV file.")
    try {
      const { pcm, sampleRate } = await renderComposition(ev, nt, d.sampleRate, instrument, playNote)
      downloadBlob(wavBlob(pcm, sampleRate), title + " (" + instrument + ").wav")
      setStatus("Audio exported"); setLive("Composition audio exported as a WAV file.")
    } catch (err) {
      setStatus("Audio export failed"); alert("Audio export failed: " + (err as Error).message)
    } finally { setExporting(false) }
  }

  function exportOriginalAudio() {
    const d = data.current; if (!d.pcm) return
    try {
      downloadBlob(wavBlob(d.pcm, d.sampleRate), title + " (original).wav")
      setStatus("Original audio exported"); setLive("Original recording exported as a WAV file.")
    } catch (err) { setStatus("Audio export failed"); alert("Audio export failed: " + (err as Error).message) }
  }
  function openRec(r: StoredRec) {
    try {
      const pcm = storage.decodePcm(r.pcm)
      loadPcm(pcm, r.sampleRate, r.title, { ...mapping.DEFAULT_CONFIG, ...(r.config || {}) })
      data.current.id = r.id; setPlace(r.place || ""); setScreen("results")
    } catch (err) { alert("Could not open: " + (err as Error).message) }
  }


  function replayRecording(startFrac = 0) {
    const d = data.current; if (!d.pcm) return
    stopReplay()
    const ctx = new AudioContext()
    const buf = ctx.createBuffer(1, d.pcm.length, d.sampleRate)
    buf.copyToChannel(d.pcm, 0)
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination)
    replayCtx.current = ctx; replaySrc.current = src
    const totalSec = d.pcm.length / d.sampleRate

    const offsetSec = Math.max(0, Math.min(totalSec, startFrac * totalSec))

    replayStart.current = ctx.currentTime - offsetSec
    src.onended = () => stopReplay()
    src.start(0, offsetSec)
    setReplaying(true); setLive(startFrac > 0 ? "Replaying from the scrub position." : "Replaying the original recording.")
    const tick = () => {
      if (!replayCtx.current) return
      const elapsed = replayCtx.current.currentTime - replayStart.current
      const clipFrac = cursor.cursorFraction(elapsed, totalSec)

      const local = timewin.clipToLocal(viewWin, clipFrac)
      const brushLocal = brushForOverlay()
      if (curWave.current) viz.drawOverlay(curWave.current, brushLocal, local)
      if (curSpec.current) viz.drawOverlay(curSpec.current, brushLocal, local)
      if (curRoll.current) viz.drawOverlay(curRoll.current, brushLocal, local)
      if (cursor.isFinished(elapsed, totalSec)) return
      replayRaf.current = requestAnimationFrame(tick)
    }
    replayRaf.current = requestAnimationFrame(tick)
  }

  function brushForOverlay(): { start: number | null; end: number | null } | null {
    const d = data.current
    if (!brush || !d.pcm) return null
    const ls = timewin.clipToLocal(viewWin, brush.start / d.pcm.length)

    const le = timewin.clipToLocal(viewWin, brush.end / d.pcm.length)

    if (ls == null && le == null) return null
    return {
      start: ls != null ? ls : (brush.start / d.pcm.length < viewWin.start ? 0 : 1),

      end: le != null ? le : (brush.end / d.pcm.length < viewWin.start ? 0 : 1),

    }
  }

  function seekReplay(clipFrac: number) { replayRecording(clipFrac) }
  function stopReplay() {
    if (replayRaf.current) cancelAnimationFrame(replayRaf.current)
    const src = replaySrc.current
    if (src) { try { src.onended = null; src.stop() } catch {  } }
    if (replayCtx.current) { try { replayCtx.current.close() } catch {  } }
    replaySrc.current = null; replayCtx.current = null
    setReplaying(false)

    const b = brushForOverlay()
    if (curWave.current) viz.drawOverlay(curWave.current, b, null)
    if (curSpec.current) viz.drawOverlay(curSpec.current, b, null)
    if (curRoll.current) viz.drawOverlay(curRoll.current, b, null)
  }


  function editSelected(op: { type: "delete" } | { type: "nudge"; semitones: number }) {
    const d = data.current; if (selected < 0 || !d.notes[selected]) return
    const map = editsMap.current
    map[selected] = [...(map[selected] || []), op]
    let cur = mapping.interpret(d.events[selected], config, d.sampleRate)
    for (const o of map[selected]) cur = edits.applyEdit(cur, o)
    d.notes[selected] = cur
    setEditTick((t) => t + 1)
    setLive(op.type === "delete" ? "Note deleted." : `Note nudged ${op.semitones > 0 ? "up" : "down"} a semitone.`)
    requestAnimationFrame(redraw)
  }
  function revertSelected() {
    const d = data.current; if (selected < 0) return
    delete editsMap.current[selected]
    d.notes[selected] = mapping.interpret(d.events[selected], config, d.sampleRate)
    setEditTick((t) => t + 1); setLive("Note edits reverted."); requestAnimationFrame(redraw)
  }


  function copyShareLink() {
    const link = window.location.origin + window.location.pathname + "#m=" + mapping.serializeConfig(config)
    const done = () => { setStatus("Share link copied"); setLive("Share link copied to clipboard.") }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(done, () => { window.prompt("Copy this link", link) })
    else window.prompt("Copy this link", link)
  }


  function onNoteKey(e: React.KeyboardEvent) {
    const d = data.current; if (!d.events.length) return
    if (e.key === "ArrowRight") { e.preventDefault(); setSelected((s) => Math.min(d.events.length - 1, (s < 0 ? -1 : s) + 1)) }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setSelected((s) => Math.max(0, (s < 0 ? 0 : s) - 1)) }
    else if (e.key === "Delete") { e.preventDefault(); editSelected({ type: "delete" }) }
    else if (e.key === "ArrowUp") { e.preventDefault(); editSelected({ type: "nudge", semitones: 1 }) }
    else if (e.key === "ArrowDown") { e.preventDefault(); editSelected({ type: "nudge", semitones: -1 }) }
  }


  function topPitchClasses(): string {
    const frames = data.current.frames
    if (!frames || !frames.length) return "—"
    const agg = new Float32Array(12)
    for (const f of frames) {
      const c = f.features && f.features.chroma
      if (!c) continue
      for (let i = 0; i < 12; i++) agg[i] += c[i]
    }
    const total = agg.reduce((a, b) => a + b, 0)
    if (total <= 0) return "—"
    const ranked = Array.from(agg, (v, i) => ({ i, v })).sort((a, b) => b.v - a.v)
    return ranked.slice(0, 3).filter((r) => r.v > total * 0.05).map((r) => viz.PITCH_CLASS_NAMES[r.i]).join(", ") || "—"
  }

  const sel = selected >= 0 ? { e: data.current.events[selected], n: data.current.notes[selected] } : null

  return (
    <div className="bunyi-root">
      <div className="bunyi-bg" />

      <main className="bunyi-main">
        {screen === "home" && (
          <section className="screen screen--home">
            <div className="orb-stage">
              {}
              {ripples.map((r) => (
                <span
                  key={r.id}
                  className="orb-wave"
                  style={{
                    ["--rscale" as string]: r.scale,
                    ["--rhue" as string]: `${r.hue}`,
                  }}
                />

              ))}
              <button
                data-glass-host
                type="button"
                className={"record-orb" + (orbRecording ? " is-recording" : "")}
                aria-label="Press and hold to record"
                aria-pressed={orbRecording}
                onPointerDown={(e) => { e.preventDefault(); beginOrbRecord() }}
                onPointerUp={endOrbRecord}
                onPointerLeave={endOrbRecord}
                onPointerCancel={endOrbRecord}
                onKeyDown={onOrbKeyDown}
                onKeyUp={onOrbKeyUp}
              >
                <GlassLayer material="clear" tint={0.16} blur={7} />

                <span className="orb-core">
                  {orbRecording ? (
                    <span className="orb-stop" />

                  ) : (
                    <svg className="orb-mic" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />

                    </svg>

                  )}
                </span>

              </button>

            </div>

            <p className="orb-label">{orbRecording ? `${elapsed.toFixed(1)}s · release to stop` : "Press and hold to record"}</p>

            <p className="orb-sub muted">Hold the button (or Space/Enter) while the sound plays — up to 60 seconds.</p>
            <p className="sr-only" aria-live="polite" role="status">{live}</p>

          </section>

        )}

        {screen === "record" && (
          <section className="screen screen--record">
            <p className="sr-only" aria-live="polite" role="status">{live}</p>

            <div className="rec-status">{status}</div>

            <div className="rec-timer">{elapsed.toFixed(1)}s <span className="muted">/ {Math.max(0, 60 - elapsed).toFixed(1)}s left</span></div>

            <canvas ref={liveWave} className="viz" height={140} />

            <div className="transport">
              {recState === "idle" && <GlassButton size="lg" material="clear" onClick={startRecording}>Record</GlassButton>}

              {recState === "recording" && <GlassButton size="md" onClick={() => { rec.current.pause(); setRecState("paused"); setStatus("Paused") }}>Pause</GlassButton>}

              {recState === "paused" && <GlassButton size="md" onClick={() => { rec.current.resume(); setRecState("recording"); setStatus("Recording") }}>Resume</GlassButton>}

              {(recState === "recording" || recState === "paused") && <GlassButton size="md" onClick={finishRecording}>Stop</GlassButton>}

              {(recState === "recording" || recState === "paused") && <GlassButton size="md" onClick={() => { rec.current.stop(); stopTimers(); rec.current.chunks = []; setElapsed(0); setRecState("idle"); setStatus("Discarded") }}>Discard</GlassButton>}

            </div>

            <p className="muted hint">BUNYI asks for microphone access only when you tap Record. Audio stays on your device.</p>

          </section>

        )}

        {screen === "results" && (
          <section className="screen screen--results">
            {}
            <div className="results-head">
              <input className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Recording name" />

              <GlassButton size="sm" onClick={saveRec}>Save</GlassButton>

            </div>


            {}
            <div className="meta-row">
              <input className="place-input" value={place} onChange={(e) => setPlace(e.target.value)}
                placeholder="Place or label (optional)" aria-label="Place or label" />

              <span className="meta-note muted">{new Date().toLocaleDateString()} · {navigator.userAgent.includes("Mobile") ? "mobile" : "desktop"} · {data.current.sampleRate} Hz</span>

            </div>


            {}
            <div className="stage-switch">
              <GlassTabs
                aria-label="Analysis stages"
                size="lg"
                options={[
                  { value: "listen", label: "Listen" },
                  { value: "play", label: "Play" },
                  { value: "experiment", label: "Experiment" },
                ]}
                value={section}
                onValueChange={(v) => setSection(v as "listen" | "play" | "experiment")}
              />

            </div>


            {}
            <p className="sr-only" aria-live="polite" role="status">{live}</p>


            {section === "listen" && (
              <div className="stage-body listen-body">
                {}
                <p className="listen-lead">Tap a note to trace it across all three views.</p>


                <GlassCard className="listen-controls">
                  <div className="lc-row">
                    {!replaying
                      ? <GlassButton size="sm" onClick={() => replayRecording()} aria-label="Replay the original recording">▶ Replay recording</GlassButton>
                      : <GlassButton size="sm" onClick={stopReplay} aria-label="Stop replay">■ Stop</GlassButton>}
                    <span className="muted lc-hint">Plays the actual recorded sound, not the instrument composition.</span>
                  </div>
                  <div className="lc-row" role="group" aria-label="Zoom and region controls">
                    <div className="lc-group">
                      <GlassButton size="sm" onClick={() => zoom(0.5)} aria-label="Zoom in">＋ Zoom in</GlassButton>
                      <GlassButton size="sm" onClick={() => zoom(2)} aria-label="Zoom out">－ Zoom out</GlassButton>
                    </div>
                    <div className="lc-group">
                      <GlassButton size="sm" onClick={() => setViewWin((w) => timewin.panWindow(w, -(w.end - w.start) * 0.4))} aria-label="Pan left">◀</GlassButton>
                      <GlassButton size="sm" onClick={() => setViewWin((w) => timewin.panWindow(w, (w.end - w.start) * 0.4))} aria-label="Pan right">▶</GlassButton>
                      {!timewin.isFullWindow(viewWin) && <GlassButton size="sm" onClick={resetZoom} aria-label="Reset zoom to whole recording">Fit</GlassButton>}
                    </div>
                  </div>
                  <div className="lc-row">
                    {brush
                      ? <>
                          <GlassButton size="sm" onClick={playBrush} aria-label="Play the selected region of the original recording">{brushPlaying ? "Playing region…" : "▶ Play selection"}</GlassButton>
                          <GlassButton size="sm" onClick={clearBrush} aria-label="Clear region selection">Clear</GlassButton>
                          <span className="muted lc-hint">Region {(brush.start / data.current.sampleRate).toFixed(2)}–{(brush.end / data.current.sampleRate).toFixed(2)} s</span>
                        </>
                      : <span className="muted lc-hint">Drag across a view to select a region; click to scrub.</span>}
                  </div>
                </GlassCard>

                <div className="viz-stack">
                  <figure className="viz-fig">
                    <div className="viz-wrap">
                      <canvas ref={resWave} className="viz" height={100} />

                      <canvas ref={curWave} className="viz-cursor viz-scrub" height={100} aria-hidden="true"
                        onPointerDown={onAxisPointerDown} onPointerMove={onAxisPointerMove} onPointerUp={onAxisPointerUp} />

                    </div>

                    <figcaption>Waveform<span>loudness over time</span></figcaption>
                  </figure>

                  <figure className="viz-fig">
                    <div className="viz-wrap">
                      <canvas ref={resSpec} className="viz" height={170} />

                      <canvas ref={curSpec} className="viz-cursor viz-scrub" height={170} aria-hidden="true"
                        onPointerDown={onAxisPointerDown} onPointerMove={onAxisPointerMove} onPointerUp={onAxisPointerUp} />

                    </div>

                    <figcaption>Spectrogram<span>pitch over time, colour = intensity</span></figcaption>
                  </figure>

                  <figure className="viz-fig">
                    <div className="viz-wrap">
                      <canvas ref={resRoll} className="viz" height={170} onClick={onRollClick} />

                      <canvas ref={curRoll} className="viz-cursor" height={170} aria-hidden="true" />

                    </div>

                    <figcaption>Notes<span>musical reading — tap a note</span></figcaption>
                  </figure>

                </div>


                {}
                {data.current.events.length > 0 && (
                  <div className="note-list" role="listbox" aria-label="Notes — arrow keys to navigate, up/down to nudge pitch, Delete to remove" tabIndex={0} onKeyDown={onNoteKey}>
                    {data.current.events.map((e, i) => {
                      const n = data.current.notes[i]
                      const sec = `${(e.startSample / data.current.sampleRate).toFixed(2)}–${(e.endSample / data.current.sampleRate).toFixed(2)} s`
                      const label = n && n.pitched && n.midi != null
                        ? `note ${i + 1}, MIDI ${n.midi}, ${sec}, confidence ${(e.features.pitchConfidence * 100).toFixed(0)}%${n.deleted ? ", deleted" : ""}${n.userEdited && !n.deleted ? ", user-edited" : ""}`
                        : `event ${i + 1}, non-pitched texture, ${sec}`
                      return (
                        <button key={i} role="option" aria-selected={i === selected}
                          className={"note-chip" + (i === selected ? " is-sel" : "") + (n && n.deleted ? " is-del" : "")}
                          aria-label={label} onClick={() => setSelected(i)}>
                          {n && n.pitched && n.midi != null ? n.midi : "—"}
                        </button>

                      )
                    })}
                  </div>

                )}

                {}
                {(
                  <figure className="viz-fig">
                    <canvas ref={resSoundscape} className="viz" height={120} />

                    <figcaption>Soundscape map<span>loud events, quiet stretches, repeated patterns</span></figcaption>
                  </figure>

                )}

                {}
                {sel && (
                  <GlassCard className="note-detail">
                    <h3>Where did this note come from?</h3>

                    <dl>
                      <dt>Source</dt><dd>{(sel.e.startSample / data.current.sampleRate).toFixed(2)}–{(sel.e.endSample / data.current.sampleRate).toFixed(2)} s</dd>
                      <dt>RMS (measured)</dt><dd>{sel.e.features.rms.toFixed(4)}</dd>
                      <dt>Dominant (measured)</dt><dd>{sel.e.features.dominantHz.toFixed(1)} Hz</dd>
                      <dt>Pitch confidence</dt><dd>{(sel.e.features.pitchConfidence * 100).toFixed(0)}%</dd>
                      <dt>Interpretation</dt><dd>{sel.n.deleted ? "deleted by user" : sel.n.pitched ? `MIDI ${sel.n.midi}, vel ${sel.n.velocity}` : "non-pitched texture"}</dd>
                      {sel.n.userEdited && sel.n.original && (
                        <><dt>Original (measured)</dt><dd className="orig-val">{sel.n.original.pitched ? `MIDI ${sel.n.original.midi}` : "non-pitched"} <span className="edited-badge">user-edited</span></dd></>
                      )}
                      <dt>Rule</dt><dd>{sel.n.rule}</dd>
                    </dl>

                    {}
                    <div className="note-edit-controls">
                      <GlassButton size="sm" onClick={playSegment}>Play original segment</GlassButton>

                      {sel.n.pitched && !sel.n.deleted && <GlassButton size="sm" onClick={() => editSelected({ type: "nudge", semitones: 1 })}>Pitch +1</GlassButton>}

                      {sel.n.pitched && !sel.n.deleted && <GlassButton size="sm" onClick={() => editSelected({ type: "nudge", semitones: -1 })}>Pitch −1</GlassButton>}

                      {!sel.n.deleted && <GlassButton size="sm" onClick={() => editSelected({ type: "delete" })}>Delete note</GlassButton>}

                      {sel.n.userEdited && <GlassButton size="sm" onClick={revertSelected}>Revert</GlassButton>}

                    </div>

                    <p className="muted edit-note">Edits change playback and MIDI only — the measured features above never change.</p>

                  </GlassCard>

                )}

                {}
                {(
                  <details className="legend-details">
                    <summary>What am I looking at?</summary>

                    <div className="uncertainty-legend">
                      <span><i className="lg-swatch lg-solid" /> confident pitch</span>
                      <span><i className="lg-swatch lg-faded" /> uncertain pitch (fainter, dashed)</span>
                      <span><i className="lg-swatch lg-texture" /> non-pitched — shown as texture, no invented note</span>
                    </div>

                  </details>

                )}
              </div>

            )}

            {section === "play" && (
              <div className="stage-body">
                <GlassCard className="play-card">
                  <div className="play-row">
                    <div className="transport-group">
                      <GlassButton size="md" onClick={playComposition}>{playing ? "Playing…" : "Play"}</GlassButton>
                      <GlassButton size="md" onClick={() => { player.current.stop(); setPlaying(false) }}>Stop</GlassButton>
                    </div>
                    <label className="ctrl play-instrument">Instrument
                      <select className="select" value={instrument} onChange={(e) => setInstrument(e.target.value)} aria-label="Instrument">
                        {INSTRUMENTS.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="muted play-note">Instrument changes the timbre only — not the notes, pitch, or rhythm.</p>
                </GlassCard>

                <figure className="viz-fig">
                  <canvas ref={resStaff} className="viz" height={180} />
                  <figcaption>Staff ({staffLib.clefForInstrument(instrument).clef} clef)<span>simplified score — updates with the instrument</span></figcaption>
                </figure>
                <p className="muted staff-note">Simplified score: note positions only (no key signature or beaming). The clef follows the instrument. Non-pitched moments show as a textured marker, not an invented note.</p>
              </div>
            )}

            {section === "experiment" && (
              <div className="stage-body experiment-body">
                <p className="stage-intro">Reshape how the sound becomes music, compare it, and export it. Your recording and its measured features never change.</p>

                {/* ---- Mapping: the interactive controls ---- */}
                <GlassCard className="exp-card">
                  <div className="exp-card__head">
                    <h3>Mapping</h3>
                    <div className="exp-card__actions">
                      <GlassButton size="sm" onClick={() => { const c = { ...mapping.DEFAULT_CONFIG }; setConfig(c); reinterpret(c) }}>Reset</GlassButton>
                      <GlassButton size="sm" onClick={copyShareLink}>Copy share link</GlassButton>
                    </div>
                  </div>
                  <div className="ctrl-grid">
                    <label className="ctrl">Pitch source
                      <select className="select" value={config.pitchSource} onChange={(e) => { const c = { ...config, pitchSource: e.target.value }; setConfig(c); reinterpret(c) }} aria-label="Pitch source">
                        <option value="frequency">Dominant frequency</option><option value="intensity">Intensity</option>
                      </select>
                    </label>
                    <label className="ctrl">Scale
                      <select className="select" value={config.scale} onChange={(e) => { const c = { ...config, scale: e.target.value }; setConfig(c); reinterpret(c) }} aria-label="Scale">
                        <option value="chromatic">Chromatic</option><option value="major">Major</option><option value="pentatonic">Pentatonic</option>
                      </select>
                    </label>
                    {/* item 4: switchable colour encoding (viz setting, carried in the share spec). */}
                    <label className="ctrl">Note colour
                      <select className="select" value={config.colorEncoding}
                        onChange={(e) => { setConfig({ ...config, colorEncoding: e.target.value }); setLive(`Note colour: ${e.target.value === "pitch-class" ? "pitch class" : e.target.value === "loudness" ? "loudness" : "default"}.`) }}
                        aria-label="Note colour encoding">
                        <option value="default">Default (teal)</option>
                        <option value="pitch-class">Pitch class</option>
                        <option value="loudness">Loudness</option>
                      </select>
                    </label>
                    <label className="ctrl ctrl--wide">Transpose <span className="ctrl-val">{config.transpose > 0 ? `+${config.transpose}` : config.transpose} st</span>
                      <input type="range" min={-24} max={24} value={config.transpose} onChange={(e) => { const c = { ...config, transpose: +e.target.value }; setConfig(c); reinterpret(c) }} aria-label="Transpose semitones" />
                    </label>
                  </div>
                  <p className="muted exp-note">The share link carries only this mapping, never your audio.</p>
                </GlassCard>

                {/* item 6: readable summary of the current visual mapping (also the a11y description) */}
                <GlassCard className="exp-card">
                  <h3>What you're seeing</h3>

                  <dl className="summary-dl">
                    <dt>Pitch</dt><dd>vertical position</dd>
                    <dt>Loudness</dt><dd>bar opacity</dd>
                    <dt>Uncertain pitch</dt><dd>fainter, dashed</dd>
                    <dt>Non-pitched</dt><dd>texture, never an invented note</dd>
                    <dt>Now</dt><dd>pitch from <strong>{config.pitchSource === "intensity" ? "intensity" : "dominant frequency"}</strong>, <strong>{config.scale}</strong> scale, transpose <strong>{config.transpose}</strong> st, colour by <strong>{config.colorEncoding === "pitch-class" ? "pitch class" : config.colorEncoding === "loudness" ? "loudness" : "default"}</strong></dd>
                    <dt>Pitch classes</dt><dd>{topPitchClasses()}</dd>
                  </dl>

                </GlassCard>


                {}
                <GlassCard className="exp-card">
                  <h3>Sound fingerprint</h3>

                  <p className="muted exp-note">A measured acoustic summary — energy, brightness, texture, density.</p>

                  <canvas ref={resFp} className="viz" height={160} />

                </GlassCard>


                {}
                <GlassCard className="exp-card">
                  <h3>Export</h3>

                  <div className="export-actions">
                    <GlassButton size="sm" onClick={exportMidi}>MIDI</GlassButton>

                    <GlassButton size="sm" onClick={exportCompositionAudio}>{exporting ? "Rendering…" : "Audio (composition)"}</GlassButton>

                    <GlassButton size="sm" onClick={exportOriginalAudio}>Audio (original)</GlassButton>

                  </div>

                  <p className="muted exp-note">MIDI = the detected notes. Composition audio = those notes on the selected instrument (rendered offline). Original audio = your raw recording. Nothing is uploaded.</p>

                </GlassCard>


                {}
                <details className="exp-advanced">
                  <summary>Advanced: note-extraction backend</summary>

                  <div className="exp-advanced__body">
                    <GlassTabs
                      aria-label="Note-extraction backend"
                      options={[
                        { value: "dsp", label: "BUNYI own-DSP" },
                        { value: "basic-pitch", label: "Basic Pitch (beta)" },
                      ]}
                      value={backend}
                      onValueChange={(v) => { if (!backendBusy) switchBackend(v as "dsp" | "basic-pitch") }}
                    />

                    <p className="muted exp-note">
                      Own-DSP is the default and the fallback. Basic Pitch (Spotify, TensorFlow.js) is an
                      optional ML backend loaded on demand; its notes feed the same traceability, uncertainty,
                      mapping, playback and MIDI. {backendBusy ? "Loading model…" : "If it can't load here, BUNYI reverts to own-DSP automatically."}
                    </p>

                  </div>

                </details>

              </div>

            )}
          </section>

        )}

        {screen === "library" && (
          <section className="screen">
            <h2 className="section-title">Library</h2>

            <div className="list">
              {recent.length === 0 && <p className="muted">No recordings saved yet.</p>}

              {recent.map((r) => (
                <GlassCard key={r.id} className="rec-card">
                  <div onClick={() => openRec(r)} style={{ flex: 1, cursor: "pointer" }}>
                    <strong>{r.title}</strong>{r.place ? <span className="rec-place"> · {r.place}</span> : null}<br />

                    <small>{r.durationSec.toFixed(1)}s · {r.eventCount} events · {new Date(r.createdAt).toLocaleDateString()}{r.userAgent ? ` · ${r.userAgent.includes("Mobile") ? "mobile" : "desktop"}` : ""}</small>

                  </div>

                  <button className="del" onClick={() => { if (confirm("Delete?")) { storage.deleteRecording(r.id); setRecent(storage.listRecordings()) } }}>Delete</button>

                </GlassCard>

              ))}
            </div>

          </section>

        )}

        {screen === "instruments" && (
          <section className="screen screen--instruments">
            <h2 className="section-title">Instruments</h2>

            <p className="muted">Scroll to pick. The centred instrument is selected.</p>

            <InstrumentPicker
              selected={instrument}
              onSelect={(id) => {
                setInstrument(id)
                const ctx = new AudioContext(); const g = ctx.createGain(); g.gain.value = 0.6; g.connect(ctx.destination)
                playNote(ctx, g, id, 440, ctx.currentTime + 0.02, 0.5, 0.6); setTimeout(() => ctx.close(), 1200)
              }}
            />

          </section>

        )}

        {screen === "about" && (
          <section className="screen about about--onepage">
            <h2 className="section-title">About BUNYI</h2>


            <GlassCard className="about-box about-box--lead">
              <p className="about-lead"><strong>BUNYI</strong> (/ˈbuɲi/, “BOON-yee”) is the Malay word for

                 <em> sound</em> — from Proto-Malayo-Polynesian <em>*buñi</em>; a related root means
                 <em> to celebrate</em>. It turns everyday sound into a visualization you can explore and play.</p>
            </GlassCard>


            <div className="about-cols">
              <GlassCard className="about-box">
                <h3>What we do</h3>

                <p className="muted">We improve the standard spectrogram-plus-piano-roll view for everyday sound by:</p>

                <ul className="about-mini">
                  <li><strong>Traceable notes</strong> — each links to its source interval and measured features.</li>
                  <li><strong>Visible uncertainty</strong> — ambiguous pitch shown as texture, not a made-up note.</li>
                  <li><strong>Changeable mapping</strong> — alter how sound maps to music and hear it.</li>
                </ul>

              </GlassCard>

              <GlassCard className="about-box">
                <h3>How it works</h3>

                <ul className="about-mini">
                  <li><strong>Listen</strong> — record up to 60s; audio stays on your device.</li>
                  <li><strong>Visualize</strong> — waveform, spectrogram, piano roll.</li>
                  <li><strong>Explore</strong> — tap a note to trace it to its moment.</li>
                  <li><strong>Play</strong> — hear it on any instrument; timbre changes, notes don’t.</li>
                </ul>

              </GlassCard>

            </div>


            <GlassCard className="about-box about-box--foot">
              <p className="muted">Honest by design: measured acoustics are kept separate from their
                 musical interpretation; low-confidence moments show as texture, not a fabricated pitch; instruments
                 are synthesis patches, not samples.</p>

            </GlassCard>

          </section>

        )}
      </main>


      <header className="topbar">
        <span className="topbar-brand">
          <svg className="brand-logo" viewBox="0 0 48 48" fill="none" stroke="#1a1d21"
               strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {}
            <path d="M18.5 23c-2.8-3.5-4.6-8.2-4-12.4.3-2.3 1.5-3.6 2.9-3.2 1.6.5 2.6 3 3 6 .5 3.8.3 7-.3 9.6" />

            <path d="M29.5 23c2.8-3.5 4.6-8.2 4-12.4-.3-2.3-1.5-3.6-2.9-3.2-1.6.5-2.6 3-3 6-.5 3.8-.3 7 .3 9.6" />

            <path d="M24 22c6 0 10.5 4.2 10.5 9.6S30 41.5 24 41.5 13.5 37 13.5 31.6 18 22 24 22Z" />

            <circle cx="20.5" cy="30.5" r=".9" fill="#1a1d21" stroke="none" />

            <circle cx="27.5" cy="30.5" r=".9" fill="#1a1d21" stroke="none" />

            <path d="M24 33v2.2M24 35.2c-.9 0-1.6-.6-1.6-1.3M24 35.2c.9 0 1.6-.6 1.6-1.3" />

            <path d="M15 33.5l-3 .4M15 35l-2.6 1.1M33 33.5l3 .4M33 35l2.6 1.1" />

          </svg>

          <span className="brand-text">BUNYI</span>

        </span>

        <nav className="topbar-nav">
          <GlassTabs
            aria-label="Primary navigation"
            options={[
              { value: "home", label: "Home" },
              { value: "record", label: "Record" },
              { value: "library", label: "Sounds" },
              { value: "about", label: "About" },
            ]}
            value={(screen === "instruments" || screen === "results" ? "home" : screen) as "home" | "record" | "library" | "about"}
            onValueChange={(v) => go(v as Screen)}
          />

        </nav>

      </header>

    </div>

  )
}


function zeroCrossRate(buf: Float32Array): number {
  let z = 0
  for (let i = 1; i < buf.length; i++) if ((buf[i] >= 0) !== (buf[i - 1] >= 0)) z++
  return z / buf.length

}


const ITEM_H = 56
const REPEATS = 7
const MID = Math.floor(REPEATS / 2)

function InstrumentPicker({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const settle = useRef(0)
  const n = INSTRUMENTS.length
  const block = n * ITEM_H


  const rows: { id: string; name: string; family: string }[] = []
  for (let c = 0; c < REPEATS; c++) for (const i of INSTRUMENTS) rows.push(i)


  const CENTRE_OFFSET = 336 / 2 - ITEM_H / 2
  function scrollTopForRow(k: number) { return k * ITEM_H - CENTRE_OFFSET }
  function centreIndex(scrollTop: number) { return Math.round((scrollTop + CENTRE_OFFSET) / ITEM_H) }



  useEffect(() => {
    const el = ref.current; if (!el) return
    const base = INSTRUMENTS.findIndex((i) => i.id === selected)
    el.scrollTop = scrollTopForRow(MID * n + base)
    requestAnimationFrame(markCentre)

  }, [selected])


  function markCentre() {
    const el = ref.current; if (!el) return
    const idx = centreIndex(el.scrollTop)
    el.querySelectorAll(".picker-item").forEach((node, k) => {
      node.classList.toggle("is-centre", k === idx)
    })
  }

  function onScroll() {
    const el = ref.current; if (!el) return
    markCentre()

    if (el.scrollTop < block) el.scrollTop += block
    else if (el.scrollTop > block * (REPEATS - 2)) el.scrollTop -= block

    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      const idx = centreIndex(el.scrollTop)
      const id = INSTRUMENTS[((idx % n) + n) % n].id
      if (id !== selected) onSelect(id)
    }, 120)
  }

  return (
    <div className="picker">
      {}
      <div className="picker-band" aria-hidden="true" style={{ height: ITEM_H }} />

      <div className="picker-scroll" ref={ref} onScroll={onScroll} role="listbox" aria-label="Instrument">
        {rows.map((i, k) => (
          <button
            key={k}
            role="option"
            className="picker-item"
            style={{ height: ITEM_H }}
            onClick={() => {
              const el = ref.current; if (!el) return
              el.scrollTo({ top: scrollTopForRow(k), behavior: "smooth" })
              onSelect(i.id)
            }}
          >
            <span className="pi-name">{i.name}</span>

            <span className="pi-fam">{i.family}</span>

          </button>

        ))}
      </div>

    </div>

  )
}


