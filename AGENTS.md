# Working in this repo

Last validated: 2026-08-09

A sheet-music reading trainer that listens through the phone's microphone. Read
`README.md` first for what it does and why the detector is built the way it is.

## Before saying something is done

```sh
pnpm check     # format, lint, typecheck, tests — all four
```

`pnpm build` additionally compiles the catalogue. Neither of these proves the app
works: this is a real-time audio app, and the failures that matter have all been
things that only appear on a phone at a piano. "Tests pass" is not "it works".

- `?silent=1` walks the whole practice loop with no microphone and no piano.
- `?design=1` renders the design system on its own, framed at true iPhone
  viewports.
- `pnpm replay` runs the live detector over a committed recording of someone
  actually playing. Real audio has found bugs no synthetic test did.

## Things that look wrong and are not

- **`nonce` in a `useMemo` dependency list.** The linter calls it unnecessary
  because nothing reads it. It is the refresh signal — bumping it is how a
  screen is told the underlying store changed. Don't remove it.
- **Sequential `await` in loops.** Ordering is usually load-bearing.
- **The detector has no noise gate, no calibration step, and no warm-up.** Every
  one of those was tried and every one of them was the bug: three separate
  "it stopped following me" reports were a gate, a calibration wait, and a
  buffer-fill requirement. Adding a threshold in front of the detector is the
  single most reliable way to break this app.

## Design system

`src/design/` holds it. Two layers, and the split is the whole point:

- `tokens.css` — themes define a palette and map it onto a **semantic
  contract**. Components read only the contract.
- `primitives.css` — components, prefixed `ds-`.

**No component ever names a colour.** A literal hex outside `tokens.css` means a
theme can no longer change it. Same for spacing and type sizes.

Two traps that have already cost time:

- **Custom properties resolve `var()` where they are DECLARED**, then inherit as
  finished values. `--text-*` are declared on `:root, [data-distance]` for this
  reason — put them in `:root` alone and `--type-scale` overrides silently do
  nothing.
- **`styles.css` is the old stylesheet and still owns the live screens.** It
  defines `--legacy-accent` and `--legacy-radius`; those names are deliberate.
  It loads after the tokens, so anything it declares in `:root` wins. New work
  goes in the `ds-` layer.

### Two viewing distances

Browsing happens with the phone in the hand at ~35cm. Practice happens with it
propped on a music desk at ~70cm, which needs roughly twice the type size to
subtend the same angle. `[data-distance='propped']` sets that multiplier. Review
UI in the framed preview, not a desktop window — a 1700px window is how you ship
type nobody can read from the bench.

## Grading

`src/progress/store.ts`. Four outcomes per note: correct, wrong, corrected
(fumbled then fixed), missed. A correction is worth half — catching your own
mistake is a real skill, but you didn't read it on sight. That constant is used
by both the piece score and the weak-note ranking, and they must agree.

The per-pitch statistics are pooled across the whole repertoire and are the most
valuable thing the app holds; `resetPiece` deliberately leaves them alone.

## Privacy and safety

- **The repo is private, and stays private.**
- **Session recording defaults to off.** It uploads a player's audio to whoever
  is running the dev server. Don't change that default.
- `recordings/` and `.certs/` are untracked. Keep them that way.
- The app is shared from a subdomain of a real business's domain, so
  `noindex` and `robots.txt` are load-bearing, not decoration.

## Conventions

Comments explain _why_, never _what_ — the code already says what. Most comments
in here record something that was learned the hard way, so if one seems to state
the obvious, check whether it's actually recording a constraint before deleting.
