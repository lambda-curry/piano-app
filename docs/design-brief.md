# Design brief — Piano

A handoff for a design session. The goal is a coherent design system and better
components. This document covers what the app is, the constraints that make it
unusual, what has already been decided and why, and where the current design
falls short.

---

## What it is

A sheet-music reading trainer that **listens**. You prop a phone on a piano, play,
and the score follows you — it hears the notes through the microphone and waits,
marks, or moves on.

It was built for one person learning to read music. It works: a complete beginner
tried it and said he had _"learned more about reading music in the last 10 minutes
than ever in my life."_ That sentence is the product. Everything should serve it.

**Who uses it:** adult beginners and near-beginners at an acoustic or digital
piano. Not children, not professionals. Someone who can find middle C and wants
to stop guessing at everything above it.

---

## The constraint that changes everything

**This is not a phone app you hold. It is a music stand you glance at.**

- The device sits on a piano's music desk, **60–80cm away**, propped, in
  landscape.
- **The player's hands are on the keys.** During the thing the app is for, nobody
  touches the screen at all. Input arrives through an instrument.
- **Attention is on the notation**, not the interface. Any feedback the UI gives
  is read peripherally or not at all.
- Sessions are **10–30 minutes of sustained looking**, not seconds of glancing.
- Interaction happens **before and after** playing. The middle is read-only.

Almost every mobile design instinct is wrong here. Thumb reach does not matter —
nothing is within thumb reach. Density does not matter the way it does at 30cm.
What matters is legibility at distance, calm during use, and controls that can be
found and hit without leaving the bench.

---

## The other unusual constraint: a permanent light/dark split

Music notation is **dark-on-light**. It has been for five hundred years, the
notation fonts assume it, and reading white noteheads on black is measurably
worse. So the sheet area is near-white (`#fbfbfa`) and always will be.

The rest of the app is dark. The player is often in a dim room, and a full-bright
screen at eye level for half an hour is unpleasant.

**So the app is permanently two-toned**, and the seam between the light score and
the dark chrome is an unsolved design problem rather than a decision anyone made.
Right now it is a hard edge. It may want to be a frame, a shadow, a gradient, a
paper metaphor — that is a genuine open question and probably the most
interesting one here.

---

## Screens

| Screen             | Purpose                                                                           |
| ------------------ | --------------------------------------------------------------------------------- |
| **Shelf** _(home)_ | What you're working on. Pieces underway with progress, then wanted, then learned. |
| **Library**        | Everything you own — bundled, added from the catalogue, imported.                 |
| **Catalogue**      | Free public-domain pieces to browse and add.                                      |
| **Practice**       | The product. Sheet music, a cursor that follows you, floating controls.           |
| **Progress**       | Stats and which notes you're weakest on.                                          |
| **Import**         | Add a MusicXML file or a link.                                                    |

**Practice is the product; the rest is navigation to it.** If a design decision
helps the shelf but hurts practice, it is the wrong decision.

---

## What already exists

Eight React components, one 1055-line stylesheet, **nine design tokens**, 92
class names, and **a dozen hardcoded colours that drifted outside the tokens**.
There is no component library, no type scale, no spacing scale. Everything is
bespoke CSS that accreted while the audio problem was being solved.

```
--bg #0e1116   --panel #171c24   --line #262e3a
--text #e6edf3 --muted #7d8794   --accent #4b9fff
--good #3fb950 --bad #f85149     --radius 12px
```

Component-ish things that exist and want to become real primitives:

- **Piece row** — icon-free list row: title, sub-line, meta, chevron, action
  menu. Used in three screens with three slightly different shapes.
- **Action menu** — a `⋯` trigger and popover. The only overlay in the app.
- **Segmented control** — mode and hand pickers. Stacks vertically in landscape.
- **Panel** — bottom sheet in portrait, right rail in landscape. Two layouts,
  one intent.
- **Floating chrome** — auto-hiding control bar over the score during play.
- **Progress bar** — shelf rows and the practice HUD, styled separately.
- **Stat tile**, **empty state**, **alert**, **hint text** — each one-off.

---

## Decisions already made, and why

Please do not relitigate these without a reason; each cost something to learn.

1. **Landscape is the primary orientation for practice.** Reading music is
   left-to-right and the disruptive moment is the line break, not the screen
   edge. In landscape the score gets the full width and controls move to a rail.
2. **The score can be one continuous scrolling staff.** No line breaks at all,
   with the cursor held at ~28% from the left so most of what's visible is music
   not yet played. This is what flowkey, Simply Piano and Synthesia converged on.
3. **Controls disappear during play.** They float above the music and auto-hide
   after 4s; tapping the score brings them back. They overlay rather than occupy
   layout, because reflowing the score mid-practice loses the player's place.
4. **Feedback lives on the notes, not the chrome.** A full-screen flash is
   disorienting and says nothing about _where_. Current note highlights, played
   notes recede, fumbles stay red, corrected ones amber.
5. **Note names are off by default.** The app exists to teach reading; a
   permanent "play E4" readout teaches reading the readout.
6. **Staff size auto-fits the screen**, with a manual A±. Device and distance
   vary more than taste does.

---

## Colour already carries meaning

This vocabulary evolved piecemeal and needs systematising rather than replacing —
it is load-bearing and was tuned against real use.

| Meaning                | Now               | Notes                                                   |
| ---------------------- | ----------------- | ------------------------------------------------------- |
| Current note / active  | `#1f7ae0` blue    | Also the primary action colour, which may be a conflict |
| Played, fine           | `#a8b2bd` grey    | Recedes so the eye is pulled forward                    |
| Fumbled, left standing | `#e5484d` red     |                                                         |
| Fumbled, then fixed    | `#e0a109` amber   | A repaired mistake is not the same as one that stands   |
| Never played           | `#c9d1d9` outline |                                                         |
| Learned / hearing you  | `#3fb950` green   |                                                         |

Note the collision: **blue means both "this is the note you must play" and "this
is the button to press."** Inside the score and inside the chrome those never
appear together, but it is unprincipled.

---

## Where it falls short

Honest list, roughly by how much it matters:

1. **The light/dark seam is unresolved.** The single most visible unsolved thing.
2. **No type scale.** Sizes were chosen per-component. At 60–80cm, type is the
   whole legibility story and nothing was designed for that distance.
3. **No spacing scale.** Padding values are ad hoc.
4. **Portrait and landscape are two hand-written layouts** expressing one intent,
   and drift apart whenever either changes.
5. **Rows differ across the three list screens** without meaning to.
6. **Empty, loading and error states are one-offs.** The shelf's empty state got
   attention; the others did not.
7. **Colour drift** — a dozen values outside the tokens.
8. **Nothing is themed for a bright room.** Dark chrome is assumed; someone at a
   sunny window has no recourse.
9. **The practice screen has no visual sense of the piece as a whole** — a 3px
   progress line at the top is all there is.

---

## What "good" looks like here

- A beginner glances up mid-phrase and knows instantly where they are.
- Nothing on screen competes with the notation while playing.
- The app feels calm in a dim room at night, which is when people practise.
- Controls are findable without hunting, and hittable without leaning in.
- Progress feels earned and visible without being gamified into nonsense.

## Where to draw inspiration

Worth looking at, and why:

- **flowkey, Simply Piano, Synthesia** — the direct competitors. Note what they
  do during play, and how they handle the light-score/dark-app seam.
- **Reading apps** (Kindle, Instapaper) — the only other software designed for
  sustained reading at a fixed distance with chrome that gets out of the way.
- **DAWs** (Logic, Ableton) — dark interfaces, playheads, transport controls, and
  dense information that professionals read at a glance.
- **MuseScore, Dorico** — how serious notation software frames a page.
- **Physical sheet music and music stands** — the thing being replaced. Paper,
  weight, the feel of a page turn.
- **Car dashboards and cockpit instruments** — the closest analogue to the real
  constraint: read at distance, hands occupied, glanceable, calm.

## Practical notes

- Plain CSS in one file, no framework, no CSS-in-JS. A design system here means
  tokens and primitives, not a dependency.
- React 19, Vite, TypeScript. Components are small and unopinionated.
- The score is rendered by **OpenSheetMusicDisplay** into SVG. Its internals are
  not ours to restyle, but individual notes _can_ be recoloured — that is how
  feedback works today.
- Run it with `pnpm dev`; add `?silent=1` to click through every screen without a
  microphone or a piano.
- 124 tests cover behaviour, not appearance. Restyling freely is safe.
