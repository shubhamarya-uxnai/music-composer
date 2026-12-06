import * as ort from "onnxruntime-web"

// Asset resolution must never throw at import time: inside Framer srcDoc embeds
// `window.location.href` is "about:srcdoc" and `new URL("ort/", "about:srcdoc")` throws.
const CDN_ASSET_BASE = "https://cdn.jsdelivr.net/gh/shubhamarya-uxnai/music-composer@v1.3.2/"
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
  console.warn("[guitarModel] Could not configure ONNX Runtime paths:", err)
}

export interface ModelMeta {
  version: string
  instrument: string
  preprocessing: {
    instrument: string
    sr: number
    hop_length: number
    fmin_midi: number
    n_pitches: number
    bins_per_semitone: number
    n_bins: number
    chunk_frames: number
    onset_radius: number
  }
  decoding: {
    onset_thresh: number
    frame_thresh: number
    min_frames: number
  }
  metrics: {
    val_tracks: number
    frame_f1: number
    onset_f1: number
    note_f1_50ms: number
  }
  onnx_file: string
  onnx_size_mb: number
}

export interface DetectedNote {
  midi: number
  note: string
  start: number
  end: number
  confidence: number
}

export interface GuitarTranscriptionResult {
  instrument: "guitar"
  notes: DetectedNote[]
  inferenceMs: number
  numFrames: number
  meta: ModelMeta
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const

const DEFAULT_META: ModelMeta = {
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
}

let metaPromise: Promise<ModelMeta> | null = null
let sessionPromise: Promise<ort.InferenceSession> | null = null

export async function getMeta(): Promise<ModelMeta> {
  if (!metaPromise) {
    metaPromise = fetch(`${ASSET_BASE}models/model_meta.json`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Failed to load model_meta.json (${res.status})`)
        return (await res.json()) as ModelMeta
      })
      .catch((err) => {
        metaPromise = null
        console.warn("[guitarModel] Falling back to default metadata:", err)
        return DEFAULT_META
      })
  }
  return metaPromise
}

async function getSession(): Promise<ort.InferenceSession> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const meta = await getMeta()
      const modelUrl = `${ASSET_BASE}models/${meta.onnx_file || "guitar_notes_v1.onnx"}`
      return ort.InferenceSession.create(modelUrl, {
        executionProviders: ["wasm"],
      })
    })().catch((err) => {
      sessionPromise = null
      throw err
    })
  }
  return sessionPromise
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
  const outLen = Math.max(1, Math.ceil(n / 2))
  const out = new Float32Array(outLen)
  const k = DECIMATE_KERNEL
  for (let i = 0; i < outLen; i += 1) {
    const center = i * 2
    let acc = samples[center] * k[0]
    for (let tap = 1; tap <= DECIMATE_HALF; tap += 1) {
      const left = center - tap >= 0 ? samples[center - tap] : 0
      const right = center + tap < n ? samples[center + tap] : 0
      acc += (left + right) * k[tap]
    }
    out[i] = acc
  }
  return out
}

const FFT_SIZE = 2048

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

let cachedCqtPlanKey = ""
let cachedCqtPlan: OctaveCqtPlan | null = null

/**
 * Build sparse DFT-domain Hann-windowed CQT kernels for the top octave.
 * Because every lower octave halves both sample rate and target frequencies,
 * the exact same relative-frequency kernels apply across all 5 octaves.
 */
function getOctaveCqtPlan(sr: number, fminTopHz: number, binsPerOctave: number): OctaveCqtPlan {
  const key = `${sr}:${fminTopHz.toFixed(4)}:${binsPerOctave}`
  if (cachedCqtPlan && cachedCqtPlanKey === key) return cachedCqtPlan

  const fft = new Radix2FFT(FFT_SIZE)
  const q = 1 / (Math.pow(2, 1 / binsPerOctave) - 1)
  const kernels: SparseKernel[] = []
  const bufRe = new Float64Array(FFT_SIZE)
  const bufIm = new Float64Array(FFT_SIZE)
  let globalMinBin = FFT_SIZE / 2
  let globalMaxBin = 0

  for (let b = 0; b < binsPerOctave; b += 1) {
    const freq = fminTopHz * Math.pow(2, b / binsPerOctave)
    const winLen = Math.min(FFT_SIZE, Math.max(16, Math.ceil((q * sr) / freq)))
    const halfWin = Math.floor(winLen / 2)
    const center = FFT_SIZE / 2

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
      if (idx >= 0 && idx < FFT_SIZE) {
        const w = hann * norm
        const phase = omega * rel
        // Positive-frequency kernel so FFT(kernel) peaks in [1..N/2-1]; dot with conj(H) computes <frame, kernel>.
        bufRe[idx] = w * Math.cos(phase)
        bufIm[idx] = w * Math.sin(phase)
      }
    }

    fft.forward(bufRe, bufIm)

    // Keep positive-frequency DFT bins with > 1e-4 of peak kernel magnitude.
    const maxK = FFT_SIZE / 2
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
    // Scale by 1 / FFT_SIZE for Parseval's theorem on the forward FFT dot product.
    const invN = 1 / FFT_SIZE
    for (let i = 0; i < span; i += 1) {
      kRe[i] = bufRe[startBin + i] * invN
      kIm[i] = bufIm[startBin + i] * invN
    }

    if (startBin < globalMinBin) globalMinBin = startBin
    if (endBin > globalMaxBin) globalMaxBin = endBin
    kernels.push({ startBin, endBin, re: kRe, im: kIm })
  }

  cachedCqtPlanKey = key
  cachedCqtPlan = { fft, kernels, minBin: globalMinBin, maxBin: globalMaxBin }
  return cachedCqtPlan
}

/**
 * Compute log-compressed, per-track z-scored 180-bin CQT spectrogram [1, 1, 180, nFrames].
 */
function computeNormalizedCqt(
  samples22k: Float32Array,
  meta: ModelMeta["preprocessing"]
): { spec: Float32Array; nFrames: number } {
  const { sr, hop_length: hopLength, fmin_midi: fminMidi, n_bins: nBins, bins_per_semitone: binsPerSemi } = meta
  const binsPerOctave = binsPerSemi * 12 // 36
  const nOctaves = Math.round(nBins / binsPerOctave) // 5
  const nFrames = Math.max(1, Math.floor(samples22k.length / hopLength) + 1)

  const fminHz = midiToHz(fminMidi)
  const fminTopHz = fminHz * Math.pow(2, nOctaves - 1)
  const plan = getOctaveCqtPlan(sr, fminTopHz, binsPerOctave)
  const { fft, kernels, minBin, maxBin } = plan

  const spec = new Float32Array(nBins * nFrames)
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  const specARe = new Float64Array(maxBin + 1)
  const specAIm = new Float64Array(maxBin + 1)
  const specBRe = new Float64Array(maxBin + 1)
  const specBIm = new Float64Array(maxBin + 1)
  const halfFft = FFT_SIZE / 2

  let octSamples = samples22k
  let octHop = hopLength

  // Traverse from highest octave down to lowest, decimating by 2 at each step.
  for (let oct = nOctaves - 1; oct >= 0; oct -= 1) {
    const baseBin = oct * binsPerOctave
    const octLen = octSamples.length

    // Pack two real frames (t and t+1) into one complex FFT: frameA in re[], frameB in im[].
    for (let t = 0; t < nFrames; t += 2) {
      const hasB = t + 1 < nFrames
      const startA = t * octHop - halfFft
      const startB = hasB ? (t + 1) * octHop - halfFft : 0

      for (let n = 0; n < FFT_SIZE; n += 1) {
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
        const conjK = FFT_SIZE - k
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

      for (let b = 0; b < binsPerOctave; b += 1) {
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

    if (oct > 0) {
      octSamples = decimateBy2(octSamples)
      octHop = Math.max(1, Math.round(octHop / 2))
    }
  }

  // Per-track z-score standardization: (x - mean) / (std + 1e-6)
  const total = spec.length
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

  return { spec, nFrames }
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
  const minFrames = meta.decoding.min_frames ?? 4
  const fminMidi = meta.preprocessing.fmin_midi ?? 36
  const fps = meta.preprocessing.sr / meta.preprocessing.hop_length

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
    const row = pIdx * nFrames
    let t = 0
    while (t < nFrames) {
      const isOnset = onsetProb[row + t] >= onsetThresh
      const isActive = frameProb[row + t] >= frameThresh
      if (isOnset || (isActive && (t === 0 || frameProb[row + t - 1] < frameThresh))) {
        let end = t + 1
        while (end < nFrames && frameProb[row + end] >= frameThresh) {
          if (
            end > t + 1 &&
            onsetProb[row + end] >= onsetThresh &&
            onsetProb[row + end] > onsetProb[row + end - 1]
          ) {
            break
          }
          end += 1
        }
        if (end - t >= minFrames) {
          let frameMean = 0
          for (let f = t; f < end; f += 1) frameMean += frameProb[row + f]
          frameMean /= end - t
          const conf = Math.max(onsetProb[row + t], frameMean)
          notes.push({
            midi,
            note: noteName,
            start: Math.round((t / fps) * 10000) / 10000,
            end: Math.round((end / fps) * 10000) / 10000,
            confidence: Math.round(conf * 10000) / 10000,
          })
        }
        t = end
      } else {
        t += 1
      }
    }
  }

  notes.sort((a, b) => a.start - b.start || a.midi - b.midi)
  return notes
}

export async function transcribe(
  samples: Float32Array,
  sourceRate: number
): Promise<GuitarTranscriptionResult> {
  const [meta, session] = await Promise.all([getMeta(), getSession()])
  const t0 = performance.now()

  const mono22k = resampleMono(samples, sourceRate, meta.preprocessing.sr)
  const { spec, nFrames } = computeNormalizedCqt(mono22k, meta.preprocessing)

  const inputTensor = new ort.Tensor("float32", spec, [1, 1, meta.preprocessing.n_bins, nFrames])
  const outputs = await session.run({ cqt: inputTensor })
  const onsetLogits = outputs.onset_logits.data as Float32Array
  const frameLogits = outputs.frame_logits.data as Float32Array

  const notes = decodeNotes(onsetLogits, frameLogits, meta.preprocessing.n_pitches, nFrames, meta)
  const inferenceMs = Math.round(performance.now() - t0)

  return {
    instrument: "guitar",
    notes,
    inferenceMs,
    numFrames: nFrames,
    meta,
  }
}

declare global {
  interface Window {
    __acousticGuitarModel?: {
      transcribe: typeof transcribe
      getMeta: typeof getMeta
    }
  }
}

if (typeof window !== "undefined") {
  window.__acousticGuitarModel = { transcribe, getMeta }
}
