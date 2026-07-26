// Audio constants live apart from the model wrapper on purpose.
//
// Importing so much as a number from `amt.ts` pulls TensorFlow into the bundle —
// over a megabyte for a value the live practice path needs but the model itself
// no longer serves. Keeping them here lets the app ship without the model while
// the diagnostics page still loads it on demand.

export const AUDIO_SAMPLE_RATE = 22050;

const FFT_HOP = 256;

/** Basic Pitch's native window: 2 seconds less one hop. */
export const AUDIO_N_SAMPLES = AUDIO_SAMPLE_RATE * 2 - FFT_HOP; // 43844

export const ANNOTATIONS_FPS = Math.floor(AUDIO_SAMPLE_RATE / FFT_HOP); // 86
