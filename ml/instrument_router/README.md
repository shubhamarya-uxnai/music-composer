# Acoustic Matrix — Instrument Identifier / Presence Router (`instrument_router_v1`)

Self-contained Google Colab training package for the multi-label **Instrument Identifier / Presence Router** trained across **Guitar** (GuitarSet), **Piano** (MAESTRO v3.0.0 rendered via FluidSynth), and **Drums** (Groove MIDI Dataset v1.0.0) solo and mixed audio windows.

## Files
- `Train_AcousticMatrix_Instrument_Router.ipynb` — 7-cell Colab notebook that downloads official clips from GuitarSet, MAESTRO v3.0.0, and Groove v1.0.0, caches normalized 22050 Hz mono waveforms, trains `InstrumentRouterCRNN` on solo/2-stem/3-stem/noise mixes, evaluates solo cross-talk (3×3 confusion/response matrix) + mixed F1, and exports single-file ONNX + metadata.

## How to Run in Google Colab (5 Steps)
1. Open Google Drive and create a folder named `Acoustic_Matrix_Router`.
2. Upload `Train_AcousticMatrix_Instrument_Router.ipynb` into `MyDrive/Acoustic_Matrix_Router/`.
3. Double-click the notebook to open it in **Google Colab**.
4. Set **Runtime → Change runtime type → L4 GPU** (or **A100 GPU**), then click **Runtime → Run all**.
5. When training finishes (~15–25 min on L4), Colab auto-disconnects to preserve compute units and saves:
   - `MyDrive/Acoustic_Matrix_Router/exports/instrument_router_v1.onnx`
   - `MyDrive/Acoustic_Matrix_Router/exports/model_meta.json`
   - `MyDrive/Acoustic_Matrix_Router/eval/eval_router_matrix.png`
   - `MyDrive/Acoustic_Matrix_Router/eval/sample_prediction.json`

## ONNX & JSON Contract (for Acoustic Matrix)
- **Input:** `mel` — `float32[batch, 1, 128, frames]` (`sr=22050`, `n_fft=1024`, `hop_length=256`, `n_mels=128`, `fmin=20.0`, `fmax=11025.0`, `power=1.0`, `log1p(10.0 * mel)` z-score standardized per chunk/clip).
- **Outputs:**
  - `clip_logits` — `float32[batch, 3]` (sigmoid probabilities for `["guitar", "piano", "drums"]`)
  - `frame_logits` — `float32[batch, 3, frames]` (per-frame instrument presence logits)
- **Instruments Order:** `["guitar", "piano", "drums"]` (indices `0`, `1`, `2`), default `presence_thresh = 0.45`.
- **Evaluation (`eval/sample_prediction.json`):** Contains `solo_mean_prob_matrix`, `solo_positive_rate_matrix`, `per_class_f1`, `macro_f1`, and sample solo/mixed predictions.
