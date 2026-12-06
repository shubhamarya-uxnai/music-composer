# Acoustic Matrix — Guitar Note & Onset Model (Phase 1)

Self-contained Google Colab training package for single-instrument note + onset transcription (**Guitar** via **GuitarSet**), using the same Colab + Google Drive workflow as `avatar_kit/final_lora_package/`.

## Files
- `Train_AcousticMatrix_Guitar_Notes.ipynb` — 7-cell Colab notebook that downloads GuitarSet, caches CQT spectrograms, trains `GuitarNoteCRNN`, evaluates on held-out player `05`, and exports ONNX + metadata.

## How to Run in Google Colab (5 Steps)
1. Open Google Drive and create a folder named `Acoustic_Matrix_Guitar`.
2. Upload `Train_AcousticMatrix_Guitar_Notes.ipynb` into `MyDrive/Acoustic_Matrix_Guitar/`.
3. Double-click the notebook to open it in **Google Colab**.
4. Set **Runtime → Change runtime type → L4 GPU** (or **A100 GPU**), then click **Runtime → Run all**.
5. When training finishes (~12–20 min on L4), Colab auto-disconnects to preserve compute units and saves:
   - `MyDrive/Acoustic_Matrix_Guitar/exports/guitar_notes_v1.onnx`
   - `MyDrive/Acoustic_Matrix_Guitar/exports/model_meta.json`
   - `MyDrive/Acoustic_Matrix_Guitar/eval/eval_pianoroll.png`
   - `MyDrive/Acoustic_Matrix_Guitar/eval/sample_prediction.json`

## ONNX & JSON Contract (for Acoustic Matrix Phase 2)
- **Input:** `cqt` — `float32[batch, 1, 180, frames]` (`sr=22050`, `hop_length=256`, `fmin=C2 (MIDI 36)`, `3` bins/semitone, `log1p(10 * |cqt|)` standardized per track).
- **Outputs:**
  - `onset_logits` — `float32[batch, 60, frames]` (`MIDI 36..95`)
  - `frame_logits` — `float32[batch, 60, frames]` (`MIDI 36..95`)
  - `instrument_logits` — `float32[batch, 1, frames]` (ready to expand from `1 → N` instruments as we add Piano, Flute, etc.)
- **Decoded JSON (`sample_prediction.json`):** `{ track, instrument, notes: [{ midi, note, start, end, confidence }], metrics }`.
