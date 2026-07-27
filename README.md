# Piano

A sheet-music reading trainer that listens. Prop a phone on the piano, play, and
the score follows you — it hears the notes through the microphone and waits,
marks, or moves on.

Built for one person learning to read music, and it works: a complete beginner
tried it and said he'd *"learned more about reading music in the last 10 minutes
than ever in my life."*

## What it does

- **Follows you as you play.** Wait mode holds each note until you play it, so
  there is no time pressure while you are still decoding the staff. Tempo mode
  moves on a clock.
- **Hears an acoustic instrument through a phone mic.** No MIDI cable, no
  keyboard support required.
- **Marks what happened on the score.** Fumbles turn red, ones you go back and
  fix turn amber, and notes never played stay outlined.
- **Tracks which notes you are slow on**, not just which pieces you have played.
- **Works offline, keeps nothing on a server.** No accounts. Everything is on
  the device, with an export if you want a copy.

## Running it

```sh
pnpm install
pnpm dev
```

Testing the microphone needs a **secure context**, so a phone cannot use
`http://<lan-ip>` — the browser silently denies the mic. Point `PIANO_DEV_HOST`
at a name your phone can reach over HTTPS:

```sh
export PIANO_DEV_HOST=your-machine.your-tailnet.ts.net
pnpm cert     # issues a certificate for that name
pnpm dev
```

Add `?silent=1` to click through the whole app without a microphone.

```sh
pnpm test     # unit tests, including against a real recording
pnpm build    # compiles the catalogue, typechecks, builds
pnpm serve    # serves the production build for sharing
```

## How it works

The interesting constraint is that **the score already says what comes next**, so
the question is never "what note is this?" — only "did the expected note just
start?" That is a few hundred FFT bin lookups rather than a neural net, and the
difference is the cursor moving *with* the playing instead of half a second
behind it.

```
src/
  audio/     microphone capture, pitch verification, recording
  engine/    matcher (wait + tempo), listener (mic -> notes)
  score/     compact notation -> MusicXML, catalogue, import, timeline
  progress/  local storage, shelf, weak-note ranking
  ui/        shelf, library, catalogue, practice, progress
```

Some of this was learned the hard way and is worth knowing before changing it:

- **Detection is per-pitch, never global.** A running median over the whole
  signal is pushed upward by the player's own attacks until nothing clears it —
  measured, latency drifted from 11ms to 156ms across eight notes and then
  stalled entirely.
- **Nothing expensive runs on the main thread.** Basic Pitch is present for the
  diagnostics page only. Running it live starved requestAnimationFrame and made
  the scroll stutter on a current-generation phone; it was contention, not
  compute.
- **The analysis window is asymmetric.** A symmetric Hann tapers to zero at both
  ends, so a freshly struck note sits exactly where the window weight vanishes —
  about 93ms of pure latency before anything else.
- **Everything ahead of the detector matters more than the detector.** Three
  reported "it stopped following me" failures were a noise gate, a calibration
  wait, and a buffer-fill requirement. None were the detection code.

`pnpm replay` runs the live detector over a recorded session. Real audio found
bugs no synthetic test did, so there is a real recording committed as a fixture.

## Music

Everything bundled and in the catalogue is public domain, authored in a compact
notation that is compiled to MusicXML with every measure checked against its time
signature. You can also import your own MusicXML — `.musicxml`, `.xml`, or the
zipped `.mxl` that MuseScore exports — from a file or a link. Anything in a score
that cannot be graded is reported rather than left to fail silently.

## Licence

Private. The bundled music is public domain; the code is not licensed for
redistribution.
