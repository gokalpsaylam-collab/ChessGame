# Battle cry recordings (optional)

Put recorded check calls here, one folder per civilization:

    turkish/check-1.mp3   japanese/check-1.mp3   roman/check-1.mp3   egyptian/check-1.mp3

then list them in `RECORDED` in `src/audio/voice.ts`, in the same order as the lines
in `CIV_VOICES` (null for a line without a recording). Recorded files take priority
over the device's speech voices.
