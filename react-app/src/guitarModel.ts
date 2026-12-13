import * as ort from "onnxruntime-web"

// Asset resolution must never throw at import time: inside Framer srcDoc embeds
// `window.location.href` is "about:srcdoc" and `new URL("ort/", "about:srcdoc")` throws.
const CDN_ASSET_BASE = "https://cdn.jsdelivr.net/gh/shubhamarya-uxnai/music-composer@v1.4.0/"
const ORT_NPM_BASE = "https://unpkg.com/onnxruntime-web@1.31.1/dist/"

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value)
}

function resolveAssetBase(): string {
  try {
    // The bundle lives in <root>/assets/, so its parent is the site root (works on GitHub Pages and CDNs).
    const moduleUrl = import.meta.url
    if (isHttpUrl(moduleUrl)) return new URL("../", moduleUrl).href
  } catch {
    // fall through
  }
  try {
    if (typeof document !== "undefined" && isHttpUrl(document.baseURI)) return new URL("./", document.baseURI).href
  } catch {
    // fall through
  }
  return CDN_ASSET_BASE
}

const ASSET_BASE = resolveAssetBase()

// The ORT WASM runtime (~28 MB) is deliberately NOT stored in this repo: jsDelivr's GitHub endpoint caps files at
// 20 MB and whole packages at 50 MB (files past the cap return 403, including small ones). Always load it from npm.
const WASM_BASE = ORT_NPM_BASE

try {
  ort.env.wasm.wasmPaths = WASM_BASE
  ort.env.wasm.numThreads = 1
} catch (err) {
  console.warn("[acousticModels] Could not configure ONNX Runtime paths:", err)
}

export type InstrumentId = "guitar" | "piano" | "drums"

export interface ModelMeta {
  version: string
  instrument: InstrumentId | string
  preprocessing: {
    instrument: string
    sr: number
    hop_length: number
    fmin_midi?: number
    n_pitches?: number
    bins_per_semitone?: number
    n_bins?: number
    clip_seconds?: number
    n_fft?: number
    n_mels?: number
    fmin?: number
    fmax?: number
    mel_power?: number
    n_classes?: number
    drum_classes?: string[]
    chunk_frames: number
    onset_radius: number
  }
  drum_classes?: string[]
  gm_midi_map?: Record<string, number>
  decoding: {
    onset_thresh: number
    frame_thresh?: number
    min_frames?: number
    min_sep_frames?: number
  }
  metrics: {
    val_tracks: number
    frame_f1?: number
    onset_f1?: number
    note_f1_50ms?: number
    overall_onset_f1_50ms?: number
    per_class_f1_50ms?: Record<string, number>
  }
  onnx_file: string
  onnx_size_mb: number
}

export interface DetectedNote {
  midi: number | null
  note: string
  start: number
  end: number
  confidence: number
  freqHz: number
  classId?: number
  isPercussive?: boolean
}

export interface TranscriptionResult {
  instrument: InstrumentId
  notes: DetectedNote[]
  inferenceMs: number
  numFrames: number
  meta: ModelMeta
}

export type GuitarTranscriptionResult = TranscriptionResult

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const

const DEFAULT_DRUM_CLASSES = [
  "kick",
  "snare",
  "hihat_closed",
  "hihat_open",
  "tom_low",
  "tom_mid_high",
  "crash",
  "ride",
  "percussion",
] as const

const DRUM_FREQ_HZ: Record<string, number> = {
  kick: 60,
  tom_low: 110,
  snare: 220,
  tom_mid_high: 310,
  percussion: 750,
  ride: 2800,
  crash: 4800,
  hihat_open: 6800,
  hihat_closed: 8800,
}

const MODEL_FILES: Record<InstrumentId, { metaFile: string; onnxFallback: string }> = {
  guitar: { metaFile: "model_meta.json", onnxFallback: "guitar_notes_v1.onnx" },
  piano: { metaFile: "piano_model_meta.json", onnxFallback: "piano_notes_v1.onnx" },
  drums: { metaFile: "drums_model_meta.json", onnxFallback: "drum_hits_v1.onnx" },
}

const DEFAULT_META: Record<InstrumentId, ModelMeta> = {
  guitar: {
    version: "1.0.0",
    instrument: "guitar",
    preprocessing: {
      instrument: "guitar",
      sr: 22050,
      hop_length: 256,
      fmin_midi: 36,
      n_pitches: 60,
      bins_per_semitone: 3,
      n_bins: 180,
      chunk_frames: 256,
      onset_radius: 1,
    },
    decoding: {
      onset_thresh: 0.45,
      frame_thresh: 0.4,
      min_frames: 4,
    },
    metrics: {
      val_tracks: 60,
      frame_f1: 0.8497,
      onset_f1: 0.6982,
      note_f1_50ms: 0.8237,
    },
    onnx_file: "guitar_notes_v1.onnx",
    onnx_size_mb: 3.66,
  },
  piano: {
    version: "1.0.0",
    instrument: "piano",
    preprocessing: {
      instrument: "piano",
      sr: 22050,
      hop_length: 256,
      fmin_midi: 21,
      n_pitches: 88,
      bins_per_semitone: 3,
      n_bins: 264,
      clip_seconds: 30.0,
      chunk_frames: 256,
      onset_radius: 1,
    },
    decoding: {
      onset_thresh: 0.45,
      frame_thresh: 0.4,
      min_frames: 4,
    },
    metrics: {
      val_tracks: 36,
      frame_f1: 0.6161,
      onset_f1: 0.7115,
      note_f1_50ms: 0.7239,
    },
    onnx_file: "piano_notes_v1.onnx",
    onnx_size_mb: 4.99,
  },
  drums: {
    version: "1.0.0",
    instrument: "drums",
    preprocessing: {
      instrument: "drums",
      sr: 22050,
      n_fft: 1024,
      hop_length: 256,
      n_mels: 128,
      fmin: 20.0,
      fmax: 11025.0,
      mel_power: 1.0,
      n_classes: 9,
      drum_classes: [...DEFAULT_DRUM_CLASSES],
      chunk_frames: 256,
      onset_radius: 1,
    },
    drum_classes: [...DEFAULT_DRUM_CLASSES],
    decoding: {
      onset_thresh: 0.45,
      min_sep_frames: 3,
    },
    metrics: {
      val_tracks: 81,
      overall_onset_f1_50ms: 0.8606,
    },
    onnx_file: "drum_hits_v1.onnx",
    onnx_size_mb: 1.77,
  },
}

const metaPromises: Partial<Record<InstrumentId, Promise<ModelMeta>>> = {}
const sessionPromises: Partial<Record<InstrumentId, Promise<ort.InferenceSession>>> = {}

export async function getMeta(instrument: InstrumentId = "guitar"): Promise<ModelMeta> {
  if (!metaPromises[instrument]) {
    const { metaFile } = MODEL_FILES[instrument]
    metaPromises[instrument] = fetch(`${ASSET_BASE}models/${metaFile}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load ${metaFile} (${res.status})`)
        return (await res.json()) as ModelMeta
      })
      .catch((err) => {
        delete metaPromises[instrument]
        console.warn(`[acousticModels] Falling back to default metadata for ${instrument}:`, err)
        return DEFAULT_META[instrument]
      })
  }
  return metaPromises[instrument]!
}

async function getSession(instrument: InstrumentId = "guitar"): Promise<ort.InferenceSession> {
  if (!sessionPromises[instrument]) {
    const { onnxFallback } = MODEL_FILES[instrument]
    sessionPromises[instrument] = (async () => {
      const meta = await getMeta(instrument)
      const modelUrl = `${ASSET_BASE}models/${meta.onnx_file || onnxFallback}`
      return ort.InferenceSession.create(modelUrl, {
        executionProviders: ["wasm"],
      })
    })().catch((err) => {
      delete sessionPromises[instrument]
      throw err
    })
  }
  return sessionPromises[instrument]!
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function midiToNote(midi: number): string {
  const idx = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  return `${NOTE_NAMES[idx]}${octave}`
}

/**
 * Resample mono audio to targetRate with a fast anti-aliasing prefilter when downsampling.
 */
function resampleMono(samples: Float32Array, sourceRate: number, targetRate: number): Float32Array {
  if (sourceRate === targetRate || samples.length === 0) return samples

  let input = samples
  if (sourceRate > targetRate * 1.05) {
    // Simple 15-tap Hamming-windowed sinc low-pass at 0.45 * targetRate to curb aliasing.
    const halfTap = 7
    const fc = (0.45 * targetRate) / sourceRate
    const kernel = new Float32Array(halfTap * 2 + 1)
    let sum = 0
    for (let k = -halfTap; k <= halfTap; k += 1) {
      const sinc = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k)
      const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * (k + halfTap)) / (halfTap * 2))
      const w = sinc * win
      kernel[k + halfTap] = w
      sum += w
    }
    for (let i = 0; i < kernel.length; i += 1) kernel[i] /= sum

    const filtered = new Float32Array(samples.length)
    const n = samples.length
    for (let i = 0; i < n; i += 1) {
      let acc = 0
      for (let k = -halfTap; k <= halfTap; k += 1) {
        const idx = i + k
        if (idx >= 0 && idx < n) acc += samples[idx] * kernel[k + halfTap]
      }
      filtered[i] = acc
    }
    input = filtered
  }

  const ratio = sourceRate / targetRate
  const outLength = Math.max(1, Math.floor(input.length / ratio))
  const out = new Float32Array(outLength)
  const maxIdx = input.length - 1
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio
    const lo = Math.floor(pos)
    const hi = lo < maxIdx ? lo + 1 : maxIdx
    const frac = pos - lo
    out[i] = input[lo] * (1 - frac) + input[hi] * frac
  }
  return out
}

// 23-tap Hamming-windowed sinc low-pass filter for 2x octave decimation (cutoff = 0.45 * pi).
const DECIMATE_HALF = 11
const DECIMATE_KERNEL = (() => {
  const k = new Float32Array(DECIMATE_HALF + 1)
  const fc = 0.225 // normalized to fs (0.45 * Nyquist)
  let sum = 0
  for (let i = 0; i <= DECIMATE_HALF; i += 1) {
    const sinc = i === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * i) / (Math.PI * i)
    const win = 0.54 - 0.46 * Math.cos((Math.PI * (i + DECIMATE_HALF)) / DECIMATE_HALF)
    const val = sinc * win
    k[i] = val
    sum += i === 0 ? val : 2 * val
  }
  for (let i = 0; i <= DECIMATE_HALF; i += 1) k[i] /= sum
  return k
})()

function decimateBy2(samples: Float32Array): Float32Array {
  const n = samples.length
  if (n === 0) return new Float32Array(1)
  const outLen = Math.max(1, Math.ceil(n / 2))
  const out = new Float32Array(outLen)
  const k = DECIMATE_KERNEL
  for (let i = 0; i < outLen; i += 1) {
    const center = i * 2
    let acc = (center < n ? samples[center] : 0) * k[0]
    for (let tap = 1; tap <= DECIMATE_HALF; tap += 1) {
      const left = center - tap >= 0 && center - tap < n ? samples[center - tap] : 0
      const right = center + tap < n ? samples[center + tap] : 0
      acc += (left + right) * k[tap]
    }
    out[i] = acc
  }
  return out
}

const CQT_FFT_SIZE = 2048

class Radix2FFT {
  readonly size: number
  private readonly cosTable: Float64Array
  private readonly sinTable: Float64Array
  private readonly bitRev: Uint16Array

  constructor(size: number) {
    this.size = size
    this.cosTable = new Float64Array(size / 2)
    this.sinTable = new Float64Array(size / 2)
    this.bitRev = new Uint16Array(size)
    for (let i = 0; i < size / 2; i += 1) {
      const angle = (-2 * Math.PI * i) / size
      this.cosTable[i] = Math.cos(angle)
      this.sinTable[i] = Math.sin(angle)
    }
    const bits = Math.round(Math.log2(size))
    for (let i = 0; i < size; i += 1) {
      let x = i
      let r = 0
      for (let b = 0; b < bits; b += 1) {
        r = (r << 1) | (x & 1)
        x >>= 1
      }
      this.bitRev[i] = r
    }
  }

  /**
   * In-place forward complex FFT on real/imag arrays of length `this.size`.
   */
  forward(re: Float64Array, im: Float64Array): void {
    const n = this.size
    const bitRev = this.bitRev
    for (let i = 0; i < n; i += 1) {
      const j = bitRev[i]
      if (j > i) {
        const tr = re[i]
        re[i] = re[j]
        re[j] = tr
        const ti = im[i]
        im[i] = im[j]
        im[j] = ti
      }
    }

    const cosTable = this.cosTable
    const sinTable = this.sinTable
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1
      const step = n / len
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k += 1) {
          const tIdx = k * step
          const wr = cosTable[tIdx]
          const wi = sinTable[tIdx]
          const even = start + k
          const odd = even + half
          const or = re[odd]
          const oi = im[odd]
          const tr = wr * or - wi * oi
          const ti = wr * oi + wi * or
          re[odd] = re[even] - tr
          im[odd] = im[even] - ti
          re[even] += tr
          im[even] += ti
        }
      }
    }
  }
}

interface SparseKernel {
  startBin: number
  endBin: number
  re: Float32Array
  im: Float32Array
}

interface OctaveCqtPlan {
  fft: Radix2FFT
  kernels: SparseKernel[]
  minBin: number
  maxBin: number
}

const cqtPlanCache = new Map<string, OctaveCqtPlan>()

/**
 * Build sparse DFT-domain Hann-windowed CQT kernels for the top octave.
 * Because every lower octave halves both sample rate and target frequencies,
 * the exact same relative-frequency kernels apply across all octaves.
 */
function getOctaveCqtPlan(sr: number, fminTopHz: number, binsPerOctave: number): OctaveCqtPlan {
  const key = `${sr}:${fminTopHz.toFixed(4)}:${binsPerOctave}`
  const existing = cqtPlanCache.get(key)
  if (existing) return existing

  const fft = new Radix2FFT(CQT_FFT_SIZE)
  const q = 1 / (Math.pow(2, 1 / binsPerOctave) - 1)
  const kernels: SparseKernel[] = []
  const bufRe = new Float64Array(CQT_FFT_SIZE)
  const bufIm = new Float64Array(CQT_FFT_SIZE)
  let globalMinBin = CQT_FFT_SIZE / 2
  let globalMaxBin = 0

  for (let b = 0; b < binsPerOctave; b += 1) {
    const freq = fminTopHz * Math.pow(2, b / binsPerOctave)
    const winLen = Math.min(CQT_FFT_SIZE, Math.max(16, Math.ceil((q * sr) / freq)))
    const halfWin = Math.floor(winLen / 2)
    const center = CQT_FFT_SIZE / 2

    bufRe.fill(0)
    bufIm.fill(0)

    let l1 = 0
    for (let n = 0; n < winLen; n += 1) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / winLen))
      l1 += hann
    }
    // Match librosa.cqt(scale=True): sqrt(N_k) * L1-normalized kernel -> constant octave & noise scaling.
    const norm = Math.sqrt(winLen) / (l1 || 1)
    const omega = (2 * Math.PI * freq) / sr

    for (let n = 0; n < winLen; n += 1) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / winLen))
      const rel = n - halfWin
      const idx = center + rel
      if (idx >= 0 && idx < CQT_FFT_SIZE) {
        const w = hann * norm
        const phase = omega * rel
        // Positive-frequency kernel so FFT(kernel) peaks in [1..N/2-1]; dot with conj(H) computes <frame, kernel>.
        bufRe[idx] = w * Math.cos(phase)
        bufIm[idx] = w * Math.sin(phase)
      }
    }

    fft.forward(bufRe, bufIm)

    // Keep positive-frequency DFT bins with > 1e-4 of peak kernel magnitude.
    const maxK = CQT_FFT_SIZE / 2
    let peak = 0
    for (let k = 1; k < maxK; k += 1) {
      const mag = Math.hypot(bufRe[k], bufIm[k])
      if (mag > peak) peak = mag
    }
    const thresh = peak * 1e-4
    let startBin = 1
    while (startBin < maxK - 1 && Math.hypot(bufRe[startBin], bufIm[startBin]) < thresh) startBin += 1
    let endBin = maxK - 1
    while (endBin > startBin && Math.hypot(bufRe[endBin], bufIm[endBin]) < thresh) endBin -= 1

    const span = endBin - startBin + 1
    const kRe = new Float32Array(span)
    const kIm = new Float32Array(span)
    // Scale by 1 / CQT_FFT_SIZE for Parseval's theorem on the forward FFT dot product.
    const invN = 1 / CQT_FFT_SIZE
    for (let i = 0; i < span; i += 1) {
      kRe[i] = bufRe[startBin + i] * invN
      kIm[i] = bufIm[startBin + i] * invN
    }

    if (startBin < globalMinBin) globalMinBin = startBin
    if (endBin > globalMaxBin) globalMaxBin = endBin
    kernels.push({ startBin, endBin, re: kRe, im: kIm })
  }

  const plan = { fft, kernels, minBin: globalMinBin, maxBin: globalMaxBin }
  cqtPlanCache.set(key, plan)
  return plan
}

function zScoreStandardize(spec: Float32Array): void {
  const total = spec.length
  if (total === 0) return
  let sum = 0
  for (let i = 0; i < total; i += 1) sum += spec[i]
  const mean = sum / total

  let sqSum = 0
  for (let i = 0; i < total; i += 1) {
    const d = spec[i] - mean
    sqSum += d * d
  }
  const std = Math.sqrt(sqSum / total)
  const invStd = 1 / (std + 1e-6)
  for (let i = 0; i < total; i += 1) {
    spec[i] = (spec[i] - mean) * invStd
  }
}

/**
 * Compute log-compressed, per-track z-scored CQT spectrogram [1, 1, nBins, nFrames].
 * Supports both 5-octave Guitar (180 bins) and 8-octave Piano (264 bins) by slicing
 * the first `nBins` bins from the bottom octave upward.
 */
function computeNormalizedCqt(
  samples22k: Float32Array,
  prep: ModelMeta["preprocessing"]
): { spec: Float32Array; nFrames: number; nBins: number } {
  const sr = prep.sr ?? 22050
  const hopLength = prep.hop_length ?? 256
  const fminMidi = prep.fmin_midi ?? 36
  const nBins = prep.n_bins ?? 180
  const binsPerSemi = prep.bins_per_semitone ?? 3
  const binsPerOctave = binsPerSemi * 12 // 36
  const nOctaves = Math.ceil(nBins / binsPerOctave)
  const nFrames = Math.max(1, Math.floor(samples22k.length / hopLength) + 1)

  const fminHz = midiToHz(fminMidi)
  const fminTopHz = fminHz * Math.pow(2, nOctaves - 1)
  const plan = getOctaveCqtPlan(sr, fminTopHz, binsPerOctave)
  const { fft, kernels, minBin, maxBin } = plan

  const spec = new Float32Array(nBins * nFrames)
  const re = new Float64Array(CQT_FFT_SIZE)
  const im = new Float64Array(CQT_FFT_SIZE)
  const specARe = new Float64Array(maxBin + 1)
  const specAIm = new Float64Array(maxBin + 1)
  const specBRe = new Float64Array(maxBin + 1)
  const specBIm = new Float64Array(maxBin + 1)
  const halfFft = CQT_FFT_SIZE / 2

  let octSamples = samples22k
  let octHop = hopLength

  // Traverse from highest octave down to lowest, decimating by 2 at each step.
  for (let oct = nOctaves - 1; oct >= 0; oct -= 1) {
    const baseBin = oct * binsPerOctave
    const binsInOct = Math.min(binsPerOctave, nBins - baseBin)
    const octLen = octSamples.length

    if (binsInOct > 0) {
      // Pack two real frames (t and t+1) into one complex FFT: frameA in re[], frameB in im[].
      for (let t = 0; t < nFrames; t += 2) {
        const hasB = t + 1 < nFrames
        const startA = t * octHop - halfFft
        const startB = hasB ? (t + 1) * octHop - halfFft : 0

        for (let n = 0; n < CQT_FFT_SIZE; n += 1) {
          const idxA = startA + n
          re[n] = idxA >= 0 && idxA < octLen ? octSamples[idxA] : 0
          if (hasB) {
            const idxB = startB + n
            im[n] = idxB >= 0 && idxB < octLen ? octSamples[idxB] : 0
          } else {
            im[n] = 0
          }
        }

        fft.forward(re, im)

        // Unpack positive DFT bins [minBin..maxBin] for both frames.
        for (let k = minBin; k <= maxBin; k += 1) {
          const conjK = CQT_FFT_SIZE - k
          const zkRe = re[k]
          const zkIm = im[k]
          const zcRe = re[conjK]
          const zcIm = im[conjK]
          specARe[k] = 0.5 * (zkRe + zcRe)
          specAIm[k] = 0.5 * (zkIm - zcIm)
          if (hasB) {
            specBRe[k] = 0.5 * (zkIm + zcIm)
            specBIm[k] = 0.5 * (zcRe - zkRe)
          }
        }

        for (let b = 0; b < binsInOct; b += 1) {
          const kern = kernels[b]
          const kRe = kern.re
          const kIm = kern.im
          let dotARe = 0
          let dotAIm = 0
          let dotBRe = 0
          let dotBIm = 0

          for (let k = kern.startBin, j = 0; k <= kern.endBin; k += 1, j += 1) {
            const kr = kRe[j]
            const ki = kIm[j]
            const ar = specARe[k]
            const ai = specAIm[k]
            dotARe += ar * kr + ai * ki
            dotAIm += ai * kr - ar * ki
            if (hasB) {
              const br = specBRe[k]
              const bi = specBIm[k]
              dotBRe += br * kr + bi * ki
              dotBIm += bi * kr - br * ki
            }
          }

          const outRow = (baseBin + b) * nFrames
          spec[outRow + t] = Math.log1p(10.0 * Math.hypot(dotARe, dotAIm))
          if (hasB) {
            spec[outRow + t + 1] = Math.log1p(10.0 * Math.hypot(dotBRe, dotBIm))
          }
        }
      }
    }

    if (oct > 0) {
      octSamples = decimateBy2(octSamples)
      octHop = Math.max(1, Math.round(octHop / 2))
    }
  }

  zScoreStandardize(spec)
  return { spec, nFrames, nBins }
}

// Slaney Mel scale constants matching librosa.filters.mel(..., htk=False, norm="slaney").
const SLANEY_F_MIN = 0.0
const SLANEY_F_SP = 200.0 / 3.0
const SLANEY_MIN_LOG_HZ = 1000.0
const SLANEY_MIN_LOG_MEL = (SLANEY_MIN_LOG_HZ - SLANEY_F_MIN) / SLANEY_F_SP
const SLANEY_LOGSTEP = Math.log(6.4) / 27.0

function hzToMelSlaney(freqHz: number): number {
  if (freqHz >= SLANEY_MIN_LOG_HZ) {
    return SLANEY_MIN_LOG_MEL + Math.log(freqHz / SLANEY_MIN_LOG_HZ) / SLANEY_LOGSTEP
  }
  return (freqHz - SLANEY_F_MIN) / SLANEY_F_SP
}

function melToHzSlaney(mel: number): number {
  if (mel >= SLANEY_MIN_LOG_MEL) {
    return SLANEY_MIN_LOG_HZ * Math.exp(SLANEY_LOGSTEP * (mel - SLANEY_MIN_LOG_MEL))
  }
  return SLANEY_F_MIN + SLANEY_F_SP * mel
}

interface SparseMelBand {
  startK: number
  weights: Float32Array
}

interface MelPlan {
  fft: Radix2FFT
  hann: Float64Array
  bands: SparseMelBand[]
}

const melPlanCache = new Map<string, MelPlan>()

function getMelPlan(sr: number, nFft: number, nMels: number, fmin: number, fmax: number): MelPlan {
  const key = `${sr}:${nFft}:${nMels}:${fmin}:${fmax}`
  const existing = melPlanCache.get(key)
  if (existing) return existing

  const fft = new Radix2FFT(nFft)
  const hann = new Float64Array(nFft)
  for (let n = 0; n < nFft; n += 1) {
    hann[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / nFft))
  }

  const nFreqs = nFft / 2 + 1
  const fftFreqs = new Float64Array(nFreqs)
  for (let k = 0; k < nFreqs; k += 1) {
    fftFreqs[k] = (k * sr) / nFft
  }

  const melMin = hzToMelSlaney(fmin)
  const melMax = hzToMelSlaney(fmax)
  const melEdges = new Float64Array(nMels + 2)
  for (let i = 0; i < nMels + 2; i += 1) {
    const mel = melMin + ((melMax - melMin) * i) / (nMels + 1)
    melEdges[i] = melToHzSlaney(mel)
  }

  const bands: SparseMelBand[] = []
  for (let m = 0; m < nMels; m += 1) {
    const fLower = melEdges[m]
    const fCenter = melEdges[m + 1]
    const fUpper = melEdges[m + 2]
    const lowerSpan = fCenter - fLower || 1e-12
    const upperSpan = fUpper - fCenter || 1e-12
    const enorm = 2.0 / (fUpper - fLower || 1e-12)

    let startK = nFreqs
    let endK = -1
    const dense = new Float32Array(nFreqs)
    for (let k = 0; k < nFreqs; k += 1) {
      const fk = fftFreqs[k]
      const lower = (fk - fLower) / lowerSpan
      const upper = (fUpper - fk) / upperSpan
      const w = Math.max(0, Math.min(lower, upper)) * enorm
      if (w > 0) {
        dense[k] = w
        if (k < startK) startK = k
        if (k > endK) endK = k
      }
    }

    if (endK >= startK) {
      bands.push({ startK, weights: dense.slice(startK, endK + 1) })
    } else {
      bands.push({ startK: 0, weights: new Float32Array(0) })
    }
  }

  const plan = { fft, hann, bands }
  melPlanCache.set(key, plan)
  return plan
}

/**
 * Compute log-compressed, per-track z-scored Log-Mel spectrogram [1, 1, nMels, nFrames]
 * matching librosa.feature.melspectrogram(sr=22050, n_fft=1024, hop_length=256, n_mels=128, fmin=20, fmax=11025, power=1.0).
 */
function computeNormalizedLogMel(
  samples22k: Float32Array,
  prep: ModelMeta["preprocessing"]
): { spec: Float32Array; nFrames: number; nMels: number } {
  const sr = prep.sr ?? 22050
  const nFft = prep.n_fft ?? 1024
  const hopLength = prep.hop_length ?? 256
  const nMels = prep.n_mels ?? 128
  const fmin = prep.fmin ?? 20.0
  const fmax = prep.fmax ?? 11025.0
  const melPower = prep.mel_power ?? 1.0

  const nFrames = Math.max(1, Math.floor(samples22k.length / hopLength) + 1)
  const { fft, hann, bands } = getMelPlan(sr, nFft, nMels, fmin, fmax)

  const halfFft = nFft / 2
  const nFreqs = halfFft + 1
  const nSamples = samples22k.length

  const spec = new Float32Array(nMels * nFrames)
  const re = new Float64Array(nFft)
  const im = new Float64Array(nFft)
  const magA = new Float64Array(nFreqs)
  const magB = new Float64Array(nFreqs)

  for (let t = 0; t < nFrames; t += 2) {
    const hasB = t + 1 < nFrames
    const startA = t * hopLength - halfFft
    const startB = hasB ? (t + 1) * hopLength - halfFft : 0

    for (let n = 0; n < nFft; n += 1) {
      const idxA = startA + n
      const w = hann[n]
      re[n] = idxA >= 0 && idxA < nSamples ? samples22k[idxA] * w : 0
      if (hasB) {
        const idxB = startB + n
        im[n] = idxB >= 0 && idxB < nSamples ? samples22k[idxB] * w : 0
      } else {
        im[n] = 0
      }
    }

    fft.forward(re, im)

    magA[0] = Math.abs(re[0])
    magA[halfFft] = Math.abs(re[halfFft])
    if (hasB) {
      magB[0] = Math.abs(im[0])
      magB[halfFft] = Math.abs(im[halfFft])
    }

    for (let k = 1; k < halfFft; k += 1) {
      const conjK = nFft - k
      const zkRe = re[k]
      const zkIm = im[k]
      const zcRe = re[conjK]
      const zcIm = im[conjK]
      magA[k] = Math.hypot(0.5 * (zkRe + zcRe), 0.5 * (zkIm - zcIm))
      if (hasB) {
        magB[k] = Math.hypot(0.5 * (zkIm + zcIm), 0.5 * (zcRe - zkRe))
      }
    }

    if (melPower !== 1.0) {
      for (let k = 0; k < nFreqs; k += 1) {
        magA[k] = Math.pow(magA[k], melPower)
        if (hasB) magB[k] = Math.pow(magB[k], melPower)
      }
    }

    for (let m = 0; m < nMels; m += 1) {
      const band = bands[m]
      const w = band.weights
      const startK = band.startK
      let sumA = 0
      let sumB = 0
      for (let j = 0; j < w.length; j += 1) {
        const weight = w[j]
        sumA += weight * magA[startK + j]
        if (hasB) sumB += weight * magB[startK + j]
      }
      const outRow = m * nFrames
      spec[outRow + t] = Math.log1p(10.0 * sumA)
      if (hasB) {
        spec[outRow + t + 1] = Math.log1p(10.0 * sumB)
      }
    }
  }

  zScoreStandardize(spec)
  return { spec, nFrames, nMels }
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x))
}

function decodeNotes(
  onsetLogits: Float32Array,
  frameLogits: Float32Array,
  nPitches: number,
  nFrames: number,
  meta: ModelMeta
): DetectedNote[] {
  const onsetThresh = meta.decoding.onset_thresh ?? 0.45
  const frameThresh = meta.decoding.frame_thresh ?? 0.4
  const frameReleaseThresh = Math.min(0.25, frameThresh * 0.65)
  const minFrames = meta.decoding.min_frames ?? 4
  const maxGapFrames = 3
  const fminMidi = meta.preprocessing.fmin_midi ?? 36
  const fps = meta.preprocessing.sr / meta.preprocessing.hop_length
  const minReonsetFrames = Math.max(8, Math.round(0.14 * fps))
  const reonsetThresh = Math.max(onsetThresh + 0.1, 0.55)

  const total = nPitches * nFrames
  const onsetProb = new Float32Array(total)
  const frameProb = new Float32Array(total)
  for (let i = 0; i < total; i += 1) {
    onsetProb[i] = sigmoid(onsetLogits[i])
    frameProb[i] = sigmoid(frameLogits[i])
  }

  const notes: DetectedNote[] = []
  for (let pIdx = 0; pIdx < nPitches; pIdx += 1) {
    const midi = fminMidi + pIdx
    const noteName = midiToNote(midi)
    const freqHz = Math.round(midiToHz(midi) * 100) / 100
    const row = pIdx * nFrames
    const pitchNotes: Array<DetectedNote & { onsetPeak: number }> = []
    let t = 0
    while (t < nFrames) {
      const isOnset = onsetProb[row + t] >= onsetThresh
      const isActive = frameProb[row + t] >= frameThresh
      if (isOnset || (isActive && (t === 0 || frameProb[row + t - 1] < frameThresh))) {
        let end = t + 1
        let gapFrames = 0
        while (end < nFrames) {
          const fp = frameProb[row + end]
          if (fp >= frameReleaseThresh) {
            gapFrames = 0
            if (
              end - t >= minReonsetFrames &&
              onsetProb[row + end] >= reonsetThresh &&
              onsetProb[row + end] >= onsetProb[row + end - 1] &&
              (end === nFrames - 1 || onsetProb[row + end] > onsetProb[row + end + 1])
            ) {
              break
            }
          } else {
            gapFrames += 1
            if (gapFrames > maxGapFrames) break
          }
          end += 1
        }
        const trimmedEnd = Math.max(t + 1, end - gapFrames)
        if (trimmedEnd - t >= minFrames) {
          let frameMean = 0
          for (let f = t; f < trimmedEnd; f += 1) frameMean += frameProb[row + f]
          frameMean /= trimmedEnd - t
          const onsetPeak = onsetProb[row + t]
          const conf = Math.max(onsetPeak, frameMean)
          pitchNotes.push({
            midi,
            note: noteName,
            start: Math.round((t / fps) * 10000) / 10000,
            end: Math.round((trimmedEnd / fps) * 10000) / 10000,
            confidence: Math.round(conf * 10000) / 10000,
            freqHz,
            isPercussive: false,
            onsetPeak,
          })
        }
        t = trimmedEnd
      } else {
        t += 1
      }
    }

    for (const n of pitchNotes) {
      const prev = notes[notes.length - 1]
      if (
        prev &&
        prev.midi === n.midi &&
        ((n.start - prev.end < 0.06 && n.onsetPeak < 0.65) || n.start - prev.start < 0.14)
      ) {
        prev.end = Math.max(prev.end, n.end)
        prev.confidence = Math.max(prev.confidence, n.confidence)
      } else {
        notes.push({
          midi: n.midi,
          note: n.note,
          start: n.start,
          end: n.end,
          confidence: n.confidence,
          freqHz: n.freqHz,
          isPercussive: false,
        })
      }
    }
  }

  notes.sort((a, b) => a.start - b.start || (a.midi ?? 0) - (b.midi ?? 0))
  return notes
}

function decodeDrumHits(
  onsetLogits: Float32Array,
  nClasses: number,
  nFrames: number,
  meta: ModelMeta
): DetectedNote[] {
  const onsetThresh = meta.decoding.onset_thresh ?? 0.45
  const fps = meta.preprocessing.sr / meta.preprocessing.hop_length
  const minSepFrames = Math.max(meta.decoding.min_sep_frames ?? 3, Math.round(0.08 * fps))
  const drumClasses = meta.drum_classes ?? meta.preprocessing.drum_classes ?? [...DEFAULT_DRUM_CLASSES]

  const hits: DetectedNote[] = []
  for (let clsIdx = 0; clsIdx < nClasses; clsIdx += 1) {
    const row = clsIdx * nFrames
    const probs = new Float32Array(nFrames)
    for (let t = 0; t < nFrames; t += 1) {
      probs[t] = sigmoid(onsetLogits[row + t])
    }

    const candidates: Array<{ t: number; conf: number }> = []
    for (let t = 0; t < nFrames; t += 1) {
      const p = probs[t]
      if (p < onsetThresh) continue
      const leftOk = t === 0 || p >= probs[t - 1]
      const rightOk = t === nFrames - 1 || p > probs[t + 1]
      if (leftOk && rightOk) {
        candidates.push({ t, conf: p })
      }
    }

    const kept: Array<{ t: number; conf: number }> = []
    for (const cand of candidates) {
      const prev = kept[kept.length - 1]
      if (prev && cand.t - prev.t < minSepFrames) {
        if (cand.conf > prev.conf) {
          kept[kept.length - 1] = cand
        }
      } else {
        kept.push(cand)
      }
    }

    const classLabel = drumClasses[clsIdx] ?? `drum_${clsIdx}`
    const freqHz = DRUM_FREQ_HZ[classLabel] ?? 440
    for (const { t, conf } of kept) {
      const start = Math.round((t / fps) * 10000) / 10000
      const end = Math.round((start + 0.16) * 10000) / 10000
      hits.push({
        midi: null,
        note: classLabel,
        start,
        end,
        confidence: Math.round(conf * 10000) / 10000,
        freqHz,
        classId: clsIdx,
        isPercussive: true,
      })
    }
  }

  hits.sort((a, b) => a.start - b.start || (a.classId ?? 0) - (b.classId ?? 0))
  return hits
}

export async function transcribe(
  samples: Float32Array,
  sourceRate: number,
  instrument: InstrumentId = "guitar"
): Promise<TranscriptionResult> {
  const [meta, session] = await Promise.all([getMeta(instrument), getSession(instrument)])
  const t0 = performance.now()

  const mono22k = resampleMono(samples, sourceRate, meta.preprocessing.sr)
  let notes: DetectedNote[]
  let numFrames: number

  if (instrument === "drums") {
    const { spec, nFrames, nMels } = computeNormalizedLogMel(mono22k, meta.preprocessing)
    const inputTensor = new ort.Tensor("float32", spec, [1, 1, nMels, nFrames])
    const outputs = await session.run({ mel: inputTensor })
    const onsetLogits = outputs.onset_logits.data as Float32Array
    const nClasses = meta.preprocessing.n_classes ?? (meta.drum_classes?.length || DEFAULT_DRUM_CLASSES.length)
    notes = decodeDrumHits(onsetLogits, nClasses, nFrames, meta)
    numFrames = nFrames
  } else {
    const { spec, nFrames, nBins } = computeNormalizedCqt(mono22k, meta.preprocessing)
    const inputTensor = new ort.Tensor("float32", spec, [1, 1, nBins, nFrames])
    const outputs = await session.run({ cqt: inputTensor })
    const onsetLogits = outputs.onset_logits.data as Float32Array
    const frameLogits = outputs.frame_logits.data as Float32Array
    const nPitches = meta.preprocessing.n_pitches ?? (instrument === "piano" ? 88 : 60)
    notes = decodeNotes(onsetLogits, frameLogits, nPitches, nFrames, meta)
    numFrames = nFrames
  }

  const inferenceMs = Math.round(performance.now() - t0)
  return {
    instrument,
    notes,
    inferenceMs,
    numFrames,
    meta,
  }
}

declare global {
  interface Window {
    __acousticModels?: {
      transcribe: typeof transcribe
      getMeta: typeof getMeta
    }
    __acousticGuitarModel?: {
      transcribe: (samples: Float32Array, sourceRate: number) => Promise<TranscriptionResult>
      getMeta: () => Promise<ModelMeta>
    }
  }
}

if (typeof window !== "undefined") {
  window.__acousticModels = { transcribe, getMeta }
  window.__acousticGuitarModel = {
    transcribe: (samples: Float32Array, sourceRate: number) => transcribe(samples, sourceRate, "guitar"),
    getMeta: () => getMeta("guitar"),
  }
}
