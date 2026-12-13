# Acoustic Matrix — Drum Hit & Kit Transcription Model (9-Class GM)

Self-contained Google Colab training package for **Drums** onset transcription trained on real `.wav` + `.mid` recordings from the official **Groove MIDI Dataset (v1.0.0)**.

## Files
- `Train_AcousticMatrix_Drum_Hits.ipynb` — 7-cell Colab notebook that downloads Groove v1.0.0, pairs official `train`/`validation` recordings from `info.csv`, caches Log-Mel spectrograms, trains `DrumHitCRNN`, evaluates overall + per-class 50ms F1 via `mir_eval`, and exports single-file ONNX + metadata.

## How to Run in Google Colab (5 Steps)
1. Open Google Drive and create a folder named `Acoustic_Matrix_Drums`.
2. Upload `Train_AcousticMatrix_Drum_Hits.ipynb` into `MyDrive/Acoustic_Matrix_Drums/`.
3. Double-click the notebook to open it in **Google Colab**.
4. Set **Runtime → Change runtime type → L4 GPU** (or **A100 GPU**), then click **Runtime → Run all**.
5. When training finishes (~15–25 min on L4), Colab auto-disconnects to preserve compute units and saves:
   - `MyDrive/Acoustic_Matrix_Drums/exports/drum_hits_v1.onnx`
   - `MyDrive/Acoustic_Matrix_Drums/exports/model_meta.json`
   - `MyDrive/Acoustic_Matrix_Drums/eval/eval_drumroll.png`
   - `MyDrive/Acoustic_Matrix_Drums/eval/sample_prediction.json`

## ONNX & JSON Contract (for Acoustic Matrix)
- **Input:** `mel` — `float32[batch, 1, 128, frames]` (`sr=22050`, `n_fft=1024`, `hop_length=256`, `n_mels=128`, `fmin=20.0`, `fmax=11025.0`, `power=1.0`, `log1p(10 * mel)` z-score standardized per track).
- **Outputs:**
  - `onset_logits` — `float32[batch, 9, frames]`
  - `instrument_logits` — `float32[batch, 1, frames]`
- **9-Class GM Drum Map:**
  - `0: kick` (GM `35, 36`)
  - `1: snare` (GM `37, 38, 40`)
  - `2: hihat_closed` (GM `42, 44`, Roland `22`)
  - `3: hihat_open` (GM `46`, Roland `26`)
  - `4: tom_low` (GM `41, 43, 45`)
  - `5: tom_mid_high` (GM `47, 48, 50`)
  - `6: crash` (GM `49, 52, 55, 57`)
  - `7: ride` (GM `51, 53, 59`)
  - `8: percussion` (all other GM percussion notes)
- **Decoded JSON (`sample_prediction.json`):** `{ track, instrument, classes, hits: [{ class_id, class_name, time, confidence }], metrics }`.
