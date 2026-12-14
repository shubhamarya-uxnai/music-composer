import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import "@ba-design-system/react/styles.css"
import { Action, AriaSelect, Dialog, Field, Header, IconAction, Loader, ProgressBar, Select, UpdatesDialog } from "./ui"
import { getMeta } from "./guitarModel"
import type { DetectedNote, InstrumentId, ModelMeta } from "./guitarModel"
import engineUrl from "../../app/app.js?url"
import "./styles.css"

type AnalysisFeedback = {
  phase: "idle" | "loading" | "ready" | "error"
  progress: number
  label?: string
}

type ViewMode = "3d" | "amplitude" | "frequency"

type InstrumentEventsState = {
  instrument: InstrumentId
  track: string
  notes: DetectedNote[]
  inferenceMs: number
  meta: ModelMeta | null
  error: string | null
}

const INSTRUMENTS: ReadonlyArray<{ id: InstrumentId; label: string; defaultF1: string }> = [
  { id: "guitar", label: "Guitar", defaultF1: "82.4%" },
  { id: "piano", label: "Piano", defaultF1: "72.4%" },
  { id: "drums", label: "Drums", defaultF1: "86.1%" },
]

function formatModelBadge(meta: ModelMeta | null | undefined, instrument: InstrumentId): string {
  const fallbackF1 = INSTRUMENTS.find(item => item.id === instrument)?.defaultF1 ?? "82.4%"
  if (!meta) return `v1.0.0 · F1 ${fallbackF1}`
  const rawF1 = meta.metrics?.note_f1_50ms ?? meta.metrics?.overall_onset_f1_50ms
  const f1Text = typeof rawF1 === "number" ? `${(rawF1 * 100).toFixed(1)}%` : fallbackF1
  return `v${meta.version || "1.0.0"} · F1 ${f1Text}`
}

const APPEARANCE_DEFAULTS = {
  "data-theme": "light",
  "data-contrast": "",
  "data-temperature": "cherry",
  "data-text-scale": "1",
  "data-screen": "",
} as const

type AppearanceAttr = keyof typeof APPEARANCE_DEFAULTS
type AppearanceState = Record<AppearanceAttr, string>

function safeGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage is denied in srcDoc / sandboxed iframes (e.g. Framer embeds).
  }
}

function safeRemove(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage denial in srcDoc / sandboxed iframes.
  }
}

function readStoredAppearance(): AppearanceState {
  const next = { ...APPEARANCE_DEFAULTS } as AppearanceState
  for (const attr of Object.keys(APPEARANCE_DEFAULTS) as AppearanceAttr[]) {
    const saved = safeGet(`acoustic-v2-${attr}`)
    if (saved !== null) {
      next[attr] = saved
    } else {
      const rootAttr = document.documentElement.getAttribute(attr)
      if (rootAttr !== null) next[attr] = rootAttr
    }
  }
  return next
}

function applyAppearanceAttributes(state: AppearanceState) {
  for (const [attr, value] of Object.entries(state)) {
    if (value) document.documentElement.setAttribute(attr, value)
    else document.documentElement.removeAttribute(attr)
  }
}

function Setting({ label, value, values, onChange }: { label: string; value: string; values: [string, string][]; onChange: (next: string) => void }) {
  return <div className="setting-row"><AriaSelect label={label} value={value} options={values.map(([val, text]) => ({ value: val, label: text }))} onChange={onChange} className="setting-select" /></div>
}

function App() {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [updatesOpen, setUpdatesOpen] = useState(false)
  const [motionActive, setMotionActive] = useState(false)
  const [linkChecking, setLinkChecking] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>("3d")
  const [analysisState, setAnalysisState] = useState<AnalysisFeedback>({ phase: "idle", progress: 0 })
  const [activeInstrument, setActiveInstrument] = useState<InstrumentId>("guitar")
  const [minConfidence, setMinConfidence] = useState(45)
  const [instrumentEvents, setInstrumentEvents] = useState<InstrumentEventsState | null>(null)
  const [metaByInstrument, setMetaByInstrument] = useState<Partial<Record<InstrumentId, ModelMeta>>>({})
  const [appearance, setAppearance] = useState<AppearanceState>(() => readStoredAppearance())

  useEffect(() => {
    applyAppearanceAttributes(appearance)
  }, [appearance])

  useEffect(() => {
    let cancelled = false
    if (!metaByInstrument[activeInstrument]) {
      void getMeta(activeInstrument).then((meta) => {
        if (!cancelled) {
          setMetaByInstrument(prev => ({ ...prev, [activeInstrument]: meta }))
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [activeInstrument, metaByInstrument])

  useEffect(() => {
    document.querySelectorAll<HTMLButtonElement>(".view-mode-button").forEach((button, index) => {
      button.dataset.mode = (["3d", "amplitude", "frequency"] as const)[index]
    })
    const onMotion = (event: Event) => setMotionActive((event as CustomEvent<boolean>).detail)
    const onAnalysis = (event: Event) => setAnalysisState((event as CustomEvent<AnalysisFeedback>).detail)
    const onLink = (event: Event) => setLinkChecking(Boolean((event as CustomEvent<{ checking?: boolean }>).detail?.checking))
    const onViewMode = (event: Event) => setViewMode(((event as CustomEvent<ViewMode>).detail) || "3d")
    const onNotes = (event: Event) => {
      const detail = (event as CustomEvent<InstrumentEventsState>).detail
      const inst = detail.instrument || "guitar"
      setInstrumentEvents({ ...detail, instrument: inst })
      if (detail.meta) {
        setMetaByInstrument(prev => ({ ...prev, [inst]: detail.meta! }))
      }
    }
    window.addEventListener("acoustic:motion", onMotion)
    window.addEventListener("acoustic:analysis", onAnalysis)
    window.addEventListener("acoustic:link", onLink)
    window.addEventListener("acoustic:viewmode", onViewMode)
    window.addEventListener("acoustic:notes", onNotes)
    // The analysis and canvas engine expects these stable DOM ids and runs after React mounts.
    const script = document.createElement("script")
    script.src = engineUrl
    document.body.appendChild(script)
    return () => {
      window.removeEventListener("acoustic:motion", onMotion)
      window.removeEventListener("acoustic:analysis", onAnalysis)
      window.removeEventListener("acoustic:link", onLink)
      window.removeEventListener("acoustic:viewmode", onViewMode)
      window.removeEventListener("acoustic:notes", onNotes)
    }
  }, [])

  const updateAppearance = (attr: AppearanceAttr, value: string) => {
    safeSet(`acoustic-v2-${attr}`, value)
    setAppearance(current => ({ ...current, [attr]: value }))
  }

  const resetAppearance = () => {
    for (const attr of Object.keys(APPEARANCE_DEFAULTS) as AppearanceAttr[]) {
      safeRemove(`acoustic-v2-${attr}`)
    }
    setAppearance({ ...APPEARANCE_DEFAULTS })
  }

  const seekAudioTo = (seconds: number) => {
    const player = document.getElementById("audio-player") as HTMLAudioElement | null
    if (!player) return
    player.currentTime = Math.max(0, seconds)
    if (player.paused && player.src) {
      void player.play().catch(() => {
        // Ignore autoplay restrictions; currentTime seek still takes effect.
      })
    }
  }

  const selectInstrument = (next: InstrumentId) => {
    setActiveInstrument(next)
    window.dispatchEvent(new CustomEvent("acoustic:instrument-change", { detail: next }))
  }

  const onMinConfidenceChange = (pct: number) => {
    const clamped = Math.max(0, Math.min(95, Math.round(pct)))
    setMinConfidence(clamped)
    window.dispatchEvent(new CustomEvent("acoustic:confidence-change", { detail: clamped / 100 }))
  }

  const visibleNotes = (instrumentEvents?.notes ?? []).filter(n => Math.round(n.confidence * 100) >= minConfidence)

  const downloadEventsJson = () => {
    if (!instrumentEvents || visibleNotes.length === 0) return
    const inst = instrumentEvents.instrument || activeInstrument
    const payload = {
      track: instrumentEvents.track,
      instrument: inst,
      modelVersion: instrumentEvents.meta?.version ?? metaByInstrument[inst]?.version ?? "1.0.0",
      inferenceMs: instrumentEvents.inferenceMs,
      minConfidence: minConfidence / 100,
      events: visibleNotes,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    const baseName = instrumentEvents.track.replace(/\.[^/.]+$/, "") || "track"
    link.href = url
    link.download = `${baseName}_${inst}_events.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const activeMeta = (instrumentEvents?.instrument === activeInstrument ? instrumentEvents.meta : null) ?? metaByInstrument[activeInstrument]
  const modelBadge = formatModelBadge(activeMeta, activeInstrument)
  const activeLabel = INSTRUMENTS.find(item => item.id === activeInstrument)?.label ?? "Instrument"
  const eventUnit = activeInstrument === "drums" ? "hits" : "notes"
  const isSwitchingModel = Boolean(instrumentEvents && instrumentEvents.instrument !== activeInstrument && analysisState.phase === "loading")

  return <>
    <Header
      title="Acoustic Matrix"
      links={[
        { label: "BA Design System ↗", href: "https://shubhamarya-uxnai.github.io/BA-Design-Sytem/", external: true },
        { label: "Updates", onClick: () => setUpdatesOpen(true) },
        { label: "GitHub ↗", href: "https://github.com/shubhamarya-uxnai/music-composer", external: true },
        { label: "Portfolio ↗", href: "https://bunnyarya.framer.website/", external: true },
      ]}
      theme={(appearance["data-theme"] || "light") as "light" | "dark"}
      onThemeToggle={() => updateAppearance("data-theme", appearance["data-theme"] === "dark" ? "light" : "dark")}
    />
    <main className="app-shell">
    <section className="topbar sub-topbar" aria-label="Song analysis setup">
      <div className="source-bar" data-ba-component="Surface" data-ba-surface="default">
        <div className="upload-control"><input id="audio-file" type="file" accept="audio/*"/><Action className="upload-button" kind="primary" size="large" leadingIcon="upload" onClick={() => document.getElementById("audio-file")?.click()}>Upload audio</Action></div>
        <div className="link-field"><Field id="source-link" label="Link import contract" input="Paste a public audio/video URL" {...{ Label: false, "Leading Icon": true, "leading-icon": "link", "Tailing Icon": false, Button: false }} /></div>
        <div className="source-bar-actions"><Action id="mock-link" className="link-check-button" kind="ghost" size="large" enabled={!linkChecking}>{linkChecking && <Loader Type="Circular" className="link-loader" />}<span id="link-button-label">{linkChecking ? "Checking" : "Check link"}</span></Action></div>
      </div>
    </section>
    <section className="matrix-layout">
      <aside className="side-panel" data-ba-component="Sidebar" aria-label="Analysis details">
        <section className="panel-section status-panel"><p className="section-kicker">Current source</p><h2 id="track-name" className="section-heading">No song loaded</h2><p id="status-text" className="section-copy">Upload an MP3, WAV, M4A, or FLAC file. The browser will decode it locally and build the first acoustic map.</p>{analysisState.phase === "loading" && <div className="analysis-feedback"><Loader Type="Bar" className="analysis-bar-loader" /><ProgressBar Type="In Progress" value={analysisState.progress} className="analysis-progress" /></div>}{analysisState.phase === "ready" && <div className="analysis-feedback"><ProgressBar Type="Success" value={100} className="analysis-progress" /></div>}{analysisState.phase === "error" && <div className="analysis-feedback"><ProgressBar Type="Error" value={analysisState.progress} className="analysis-progress" /></div>}</section>
        <section className="panel-section audio-panel"><p className="section-kicker">Listen</p><audio id="audio-player" controls preload="metadata"/><p id="audio-status" className="section-copy">Audio controls appear after upload.</p></section>
        <section className="panel-section metrics-section" aria-label="Analysis metrics"><div className="metrics-grid">{([ ["BPM","metric-bpm"], ["Duration","metric-duration"], ["Beat slab","metric-beat"], ["Points","metric-points"] ] as const).map(([label,id]) => <div className="metric" key={id}><span className="metric-label">{label}</span><strong id={id} className="metric-value">--</strong></div>)}</div></section>
        <section className="panel-section guitar-notes-panel" aria-label="Instrument AI">
          <div className="guitar-notes-header">
            <p className="section-kicker">Instrument AI (CRNN v1)</p>
            <span className="guitar-model-badge">{modelBadge}</span>
          </div>
          <div className="instrument-switcher" role="group" aria-label="Instrument model">
            {INSTRUMENTS.map(({ id, label }) => {
              const selected = activeInstrument === id
              return (
                <Action
                  key={id}
                  className={selected ? "instrument-tab" : "instrument-tab instrument-tab--inactive"}
                  kind={selected ? "primary" : "ghost"}
                  size="small"
                  onClick={() => selectInstrument(id)}
                >
                  {label}
                </Action>
              )
            })}
          </div>
          {instrumentEvents === null ? (
            <p className="section-copy">
              Upload audio to transcribe {activeInstrument === "drums" ? "drum hits" : `${activeInstrument} notes`} locally with ONNX.
            </p>
          ) : isSwitchingModel ? (
            <p className="section-copy">Running {activeLabel} CRNN (ONNX)...</p>
          ) : instrumentEvents.error ? (
            <p className="section-copy guitar-notes-error">{instrumentEvents.error}</p>
          ) : (
            <>
              <div className="guitar-notes-meta">
                <span className="guitar-notes-stats">
                  <strong>{visibleNotes.length}</strong>{visibleNotes.length !== instrumentEvents.notes.length ? ` of ${instrumentEvents.notes.length}` : ""} {eventUnit} · <span>{instrumentEvents.inferenceMs} ms</span>
                </span>
                <Action
                  kind="ghost"
                  size="small"
                  leadingIcon="download"
                  enabled={visibleNotes.length > 0}
                  onClick={downloadEventsJson}
                >
                  Download JSON
                </Action>
              </div>
              <label className="confidence-filter" htmlFor="min-confidence-slider">
                <span className="confidence-filter-row">
                  <span className="section-kicker">Min confidence</span>
                  <strong className="confidence-filter-value">{minConfidence}%</strong>
                </span>
                <input
                  id="min-confidence-slider"
                  className="confidence-slider"
                  type="range"
                  min={0}
                  max={95}
                  step={1}
                  value={minConfidence}
                  onChange={event => onMinConfidenceChange(Number(event.target.value))}
                />
              </label>
              {visibleNotes.length === 0 ? (
                <p className="section-copy">
                  {instrumentEvents.notes.length === 0
                    ? `No ${activeInstrument === "drums" ? "drum hits" : `${activeInstrument} notes`} crossed the detection threshold.`
                    : `No ${eventUnit} at or above ${minConfidence}% confidence. Lower the slider to reveal them.`}
                </p>
              ) : (
                <div className="guitar-notes-list" role="list">
                  {visibleNotes.map((n, index) => (
                    <button
                      key={`${n.note}-${n.start}-${index}`}
                      type="button"
                      role="listitem"
                      className="guitar-note-row"
                      onClick={() => seekAudioTo(n.start)}
                      title={`Seek to ${n.start.toFixed(2)}s`}
                    >
                      <span className="guitar-note-pitch">{n.note}</span>
                      <span className="guitar-note-time">{n.start.toFixed(2)}–{n.end.toFixed(2)}s</span>
                      <span className="guitar-note-conf">{Math.round(n.confidence * 100)}%</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
        <details className="panel-section panel-disclosure"><summary className="panel-summary"><span className="section-kicker">Map rules</span><span className="material-symbols-rounded panel-chevron" aria-hidden="true">expand_more</span></summary><dl className="axis-list"><div><dt>X</dt><dd>Time, 0s to song end</dd></div><div><dt>Z</dt><dd>Frequency, 20Hz to 20kHz, log scale around 440Hz</dd></div><div><dt>Y</dt><dd>Amplitude, normalized dB energy</dd></div></dl></details>
        <section className="panel-section scale-panel"><p className="section-kicker">Scales</p><Select id="frequency-scale" label="Frequency" choices={[["log","Log2 around 440Hz"],["ln","Natural log"],["linear","Linear"]]}/><Select id="amplitude-scale" label="Amplitude" choices={[["db","dB perceptual"],["ln","Natural log"],["linear","Linear"]]}/></section>
        <details className="panel-section panel-disclosure pipeline"><summary className="panel-summary"><span className="section-kicker">Backend plug-in plan</span><span className="material-symbols-rounded panel-chevron" aria-hidden="true">expand_more</span></summary><ol><li><strong>yt-dlp + FFmpeg</strong> for link extraction, verification, and clean WAV normalization.</li><li><strong>librosa</strong> for production BPM, beat grid, STFT/CQT, and persisted map JSON.</li></ol></details>
      </aside>
      <section className="viewer-panel" aria-label="3D acoustic map" data-ba-component="Surface" data-ba-surface="default">
        <div className="viewer-toolbar"><div><p id="viewer-mode-label" className="section-kicker">3D acoustic space</p><p id="viewer-subtitle" className="section-copy">Demo field shown until audio is loaded.</p></div><div className="view-controls"><div className="view-switcher" aria-label="View mode"><Action className="view-mode-button" kind={viewMode === "3d" ? "primary" : "ghost"} size="small">3D</Action><Action className="view-mode-button" kind={viewMode === "amplitude" ? "primary" : "ghost"} size="small">2D Amp</Action><Action className="view-mode-button" kind={viewMode === "frequency" ? "primary" : "ghost"} size="small">2D Freq</Action></div><IconAction id="reset-view" icon="restart_alt" size="small" title="Reset view"/><IconAction id="toggle-motion" icon={motionActive ? "pause" : "play_arrow"} size="small" enabled={viewMode === "3d"} title={motionActive ? "Pause motion" : "Play motion"}/></div></div>
        <div className="timeline-toolbar" aria-label="Timeline zoom"><div className="timeline-sliders"><label><span className="section-kicker">Timeline scale</span><input id="timeline-zoom" type="range" min="1" max="8" step="0.1" defaultValue="1"/></label><span id="timeline-zoom-value" className="section-kicker">1.0x</span><label><span className="section-kicker">Timeline position</span><input id="timeline-pan" type="range" min="0" max="0" step="0.001" defaultValue="0"/></label></div><div className="timeline-appearance"><Select id="render-style" label="Render" defaultValue="surface" choices={[["points","Points"],["surface","Continuous plane"],["hybrid","Plane + points"]]}/><label><span className="section-kicker">Base</span><input id="base-color" type="color" defaultValue="#4b5563"/></label><label><span className="section-kicker">Active</span><input id="active-color" type="color" defaultValue="#68d6b9"/></label></div></div>
        <canvas id="matrix-canvas" width="1280" height="820"/><div className="legend" aria-label="Map legend"><span>Quiet</span><div className="legend-ramp"/><span>Loud</span></div>
      </section>
    </section>
    <Dialog isOpen={settingsOpen} onOpenChange={setSettingsOpen} aria-label="Appearance" className="appearance-dialog"><div className="appearance-head"><h2>Appearance</h2><IconAction icon="close" size="small" title="Close settings" onClick={() => setSettingsOpen(false)}/></div><Setting label="Theme" value={appearance["data-theme"]} values={[["dark","Dark"],["light","Light"]]} onChange={v => updateAppearance("data-theme", v)}/><Setting label="Contrast" value={appearance["data-contrast"]} values={[["","Default"],["high","High"]]} onChange={v => updateAppearance("data-contrast", v)}/><Setting label="Temperature" value={appearance["data-temperature"]} values={[["cherry","Cherry"],["warm","Warm"],["cool","Cool"]]} onChange={v => updateAppearance("data-temperature", v)}/><Setting label="Text size" value={appearance["data-text-scale"]} values={[["1","1x"],["1.2","1.2x"],["1.4","1.4x"]]} onChange={v => updateAppearance("data-text-scale", v)}/><Setting label="Screen size" value={appearance["data-screen"]} values={[["","Automatic"],["mobile","Mobile"],["tablet","Tablet"],["desktop","Desktop"]]} onChange={v => updateAppearance("data-screen", v)}/><div className="appearance-actions"><Action kind="ghost" size="small" onClick={resetAppearance}>Reset to default</Action></div><p className="section-copy appearance-version">Acoustic Matrix <strong>v1.6.0</strong> · <a href="https://github.com/shubhamarya-uxnai/music-composer/releases" target="_blank" rel="noopener noreferrer">Release history</a></p></Dialog>
  </main>
  <UpdatesDialog
    isOpen={updatesOpen}
    onOpenChange={setUpdatesOpen}
    projectName="Acoustic Matrix"
    repoUrl="https://github.com/shubhamarya-uxnai/music-composer"
    releases={[
      { version: "v1.6.0", title: "React Aria, Cherry & Shared Header", notes: "Migrated Appearance dialog and selects to React Aria BA components; adopted Cherry + Leaf Green default mode and shared Header." },
      { version: "v1.5.0", title: "React Aria Migration", notes: "Migrated Appearance dialog and selects to React Aria BA components." },
      { version: "v1.4.0", title: "Piano & Drums CRNNs", notes: "Plugged in Piano & Drums CRNNs, deduped note decoding, confidence slider, and zoomed auto-scroll." },
      { version: "v1.3.2", title: "CDN WASM & Framer Fix", notes: "Loaded ORT WASM from npm CDN and guarded Framer srcDoc." },
      { version: "v1.3.0", title: "Guitar Note & Onset CRNN", notes: "Wired Guitar Note & Onset CRNN (ONNX) with note-driven harmonic surface highlighting." },
      { version: "v1.2.3", title: "Fluid 3D/2D Canvas", notes: "Full-bleed fluid layout, responsive canvas, collapsible sidebar, and async DFT." },
      { version: "v1.2.0", title: "Sonograph Surface & BA Loaders", notes: "Ported sonograph surface upgrades and wired BA loaders and progress bars." },
    ]}
  />
  </>
}

createRoot(document.getElementById("root")!).render(<App />)
