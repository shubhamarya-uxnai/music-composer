# Acoustic Matrix — Piano Note & Onset Model (88-Key)

Self-contained Google Colab training package for single-instrument **Piano** note + onset transcription trained on a balanced 180-train / 36-validation subset of **MAESTRO v3.0.0** rendered via FluidSynth (`FluidR3_GM.sf2`).

## Files
- `Train_AcousticMatrix_Piano_Notes.ipynb` — 7-cell Colab notebook that downloads MAESTRO v3.0.0 MIDIs + metadata, renders 30s WAV clips, caches 88-key CQT spectrograms, trains `PianoNoteCRNN`, evaluates on held-out validation tracks, and exports single-file ONNX + metadata.

## How to Run in Google Colab (5 Steps)
1. Open Google Drive and create a folder named `Acoustic_Matrix_Piano`.
2. Upload `Train_AcousticMatrix_Piano_Notes.ipynb` into `MyDrive/Acoustic_Matrix_Piano/`.
3. Double-click the notebook to open it in **Google Colab**.
4. Set **Runtime → Change runtime type → L4 GPU** (or **A100 GPU**), then click **Runtime → Run all**.
5. When training finishes (~15–25 min on L4), Colab auto-disconnects to preserve compute units and saves:
   - `MyDrive/Acoustic_Matrix_Piano/exports/piano_notes_v1.onnx`
   - `MyDrive/Acoustic_Matrix_Piano/exports/model_meta.json`
   - `MyDrive/Acoustic_Matrix_Piano/eval/eval_pianoroll.png`
   - `MyDrive/Acoustic_Matrix_Piano/eval/sample_prediction.json`

## ONNX & JSON Contract (for Acoustic Matrix)
- **Input:** `cqt` — `float32[batch, 1, 264, frames]` (`sr=22050`, `hop_length=256`, `fmin=A0 (MIDI 21)`, `88` pitches `A0..C8`, `3` bins/semitone, `bins_per_octave=36`, `log1p(10 * |cqt|)` z-score standardized per track).
- **Outputs:**
  - `onset_logits` — `float32[batch, 88, frames]` (`MIDI 21..108`)
  - `frame_logits` — `float32[batch, 88, frames]` (`MIDI 21..108`)
  - `instrument_logits` — `float32[batch, 1, frames]`
- **Decoded JSON (`sample_prediction.json`):** `{ track, instrument, notes: [{ midi, note, start, end, confidence }], metrics }`.
