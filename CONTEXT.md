# Piano App — Context

## Who this is for

Jackie. One user, one device. She wants to set her phone on the piano, have it
teach her to read sheet music, play along to it, and have the app listen and
help her improve.

**Her setup:** Android phone, Chrome. Digital keyboard with **no USB/MIDI port** —
speakers and (probably) a headphone jack only. So input is **microphone-based**.

**Her level:** Knows a little. Recognizes some notes, plays simple things slowly.
Not a blank slate, not fluent. Reading notation is the skill she wants.

## Product decisions (grilled 2026-07-25)

| #   | Decision           | Choice                                                                               |
| --- | ------------------ | ------------------------------------------------------------------------------------ |
| 1   | Instrument / input | Mic-only. Digital keyboard tone detects better than acoustic.                        |
| 2   | Skill level        | Early-intermediate — skip absolute basics, real songs sooner.                        |
| 3   | Detection scope    | **Both hands, simple textures** — melody + bass + 2–3 note chords.                   |
| 4   | Pacing             | **Wait mode AND tempo mode in v1.**                                                  |
| 5   | Repertoire         | **Public-domain graded core + MusicXML/MIDI import.**                                |
| 6   | Progress model     | **Adaptive weak-note drilling** — per-note accuracy & hesitation, spaced repetition. |
| 7   | Architecture       | **Local-only PWA.** Offline, no accounts, no server. Backup export.                  |

### Open follow-ups

- Check her keyboard for a **headphone jack** (cable + USB-C adapter = clean,
  room-noise-free signal, far better accuracy than mic) and for an unnoticed
  `USB TO HOST` port or 5-pin MIDI DIN. Either would be a large upgrade.

## Technical findings (researched, not assumed)

**Polyphonic piano transcription is largely solved.** Mobile-AMT (EUSIPCO 2024)
reports 96.72% onset F1 on MAESTRO — beating Onsets-and-Frames (94.80%) — while
cutting compute 82.9% specifically to run real-time on mobile. Their augmentation
work targets _in-the-wild_ recordings: +14.3 note-F1 on realistic varied
recording conditions. Phone-mic-in-a-room is the problem they set out to solve.

**Score following is a mature field** (audio-to-score alignment). Matchmaker
(ISMIR 2025) is an open-source real-time piano score follower. Easier than blind
transcription because you match against expected notes rather than recognize
from nothing. Caveat: it's **Python**, so the online-DTW logic gets ported.

**Harmonics are a red herring for trained models.** A C fundamental puts energy
at G (3rd harmonic) and E (5th) — which is _why_ the major triad is consonant.
This breaks naive FFT peak-picking, which is why hobbyist versions fail. It does
not break modern detectors, because they key off **onset transients** (the
percussive attack of a newly struck string), and a sounding overtone has no
onset.

**Basic Pitch (Spotify) is npm-installable and runs in-browser via TF.js**, but
is **offline batch-only** — it takes a whole `AudioBuffer`, resamples to 22050 Hz,
and emits frames/onsets/contours. No streaming API. Real-time requires running it
over a sliding window. ~10x faster than real-time on desktop; unknown on her phone.

### Spike results — measured 2026-07-25, desktop (M-series, 12 cores, Chrome)

Ran both detectors against synthesised piano tones (real harmonic series, string
inharmonicity, decay). No mic, no piano — pure correctness and timing.

| Case          | Expected    | Basic Pitch | Lite       |
| ------------- | ----------- | ----------- | ---------- |
| Single C4     | C4          | ✅          | ✅         |
| Single G3     | G3          | ✅          | ✅         |
| C major triad | C4 E4 G4    | ✅          | ✅         |
| Octaves C3+C4 | C3 C4       | ✅          | ❌ C3 only |
| Two hands     | C3 C4 E4 G4 | ✅          | ❌ C3 E4   |

**Basic Pitch: 5/5 correct, including the harmonic-ghost trap.** It resolved the
C-major triad without inventing notes and found all four notes across two hands.

**Backend choice is the whole performance story.** Measured per 2s window:

| Backend         | Time      | vs real-time |
| --------------- | --------- | ------------ |
| **WASM (SIMD)** | **172ms** | **11.7×**    |
| WebGL           | ~1000ms   | 2×           |
| CPU             | 1400ms+   | ~1.4×        |

WASM beats WebGL ~2:1 because the net is small enough that GPU parallelism never
repays the texture upload/readback round trip. Op profiling shows only ~106ms of
actual kernel time across 275 kernel launches — **framework dispatch overhead
dominates, not compute**. That matters for mobile: the bottleneck scales with
single-thread CPU, not GPU class.

(An earlier isolated benchmark reported 473ms for WASM; that was an artifact of
switching backends inside one page. The warm steady-state figure is 172ms,
consistent across runs at 165–181ms.)

**The Lite detector is not viable as the primary path.** It's ~100× faster
(1–5ms) and handled the triad correctly, but it lost C4 behind C3's second
harmonic in both octave cases. Octave collisions are the known hard case for
harmonic-subtraction methods, and two-hand piano music is full of them. Keep it
as a cheap onset trigger, not as the note recogniser.

### The two candidate detection architectures

1. **Full AMT, sliding window.** Run Basic Pitch every ~250–500ms over a ~1–2s
   window. General-purpose, no score needed, well-tested model. Cost: heaviest
   compute, and window boundaries complicate onset timing.
2. **Score-informed verification.** We already know the expected notes. Detect
   onsets cheaply (spectral flux), then at each onset verify energy at the
   expected fundamentals and their harmonic signatures. Dramatically cheaper and
   more robust, since it only answers "did the expected thing happen?" rather
   than "what happened?". Likely closer to what Simply Piano/flowkey actually do.

**These are not exclusive** — (2) is the fast path, (1) is the fallback for
free-play and import. The spike measures both.

## How it's built

```
src/
  audio/     mic capture, Basic Pitch detection, noise gate, benchmarks
  score/     compact notation -> MusicXML, bundled repertoire, timeline model
  engine/    matcher (wait + tempo modes), listener (mic -> notes)
  progress/  local storage, weak-note ranking
  ui/        library, practice, progress screens, OSMD wrapper
```

**Repertoire is authored, not licensed.** Pieces are written in a compact
notation (`"E4/q E4 F4 G4 | G4 F4 E4 D4"`) and compiled to MusicXML. Measure
lengths are validated at compile time, so an authoring slip fails a test rather
than silently misrendering.

**The timeline comes from OSMD's own cursor**, not from re-parsing the notation.
That guarantees step N is exactly where the visual cursor lands after N calls to
`next()` — the two cannot drift. Note that the matcher skips rest-only steps, so
its internal index is _not_ the cursor position; `StepView.index` carries the
real one.

**Score-informed filtering is where the noise problem finally goes away.** The
listener only accepts pitches the music is about to ask for, plus notes within
two semitones so a genuine wrong-key press is still caught and reported.

### Testing without a piano

`?silent=1` runs the full practice loop with no microphone, exposing
`window.__practice.play([midi...])`. Used to verify the whole chain end to end;
also lets the app be clicked through away from an instrument.

## The gating risk

**Resolved on desktop; still open on phones.** Basic Pitch on the WASM backend
runs a 2s window in 172ms with perfect accuracy on the synthetic suite. Even if a
mid-range Android is 4× slower, that's ~700ms per 2s window — still ~3× real-time
and comfortably viable.

Remaining to measure, in order:

1. **Jake's iPhone** over the tailnet (`pnpm cert && pnpm dev`). Note iOS is
   WebKit, not Blink, and ignores the requested AudioContext rate — the mic layer
   resamples to 22050 when that happens. An iPhone result is indicative, not
   conclusive, for her Android.
2. **Jackie's Android** — needs the app published somewhere, since her phone
   isn't on the tailnet.
3. **Real acoustic conditions**: room reverb, phone placement, keyboard speaker
   tone. All synthetic results so far.

Secondary risk: **beginner alignment.** Score followers are benchmarked on
professional performances. Jackie stopping mid-bar, restarting, or repeating a
tricky measure is a harder alignment case than expressive rubato — and it's more
a design problem (recover gracefully, re-sync fast) than a signal problem.

**Nothing else gets built until the spike answers this.**
