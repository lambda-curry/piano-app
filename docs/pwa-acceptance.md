# PWA acceptance: installing and running on a phone

Everything here has to be done on a real phone. The automated checks in
`src/pwa/install.test.ts` cover only that the metadata is present and internally
consistent — they cannot tell you whether the icon looks right on a home screen,
whether the mic prompt appears, or whether the detector keeps up. Those have all
been the failures that mattered, and none of them show up in CI.

Run through this after any change to the manifest, the service worker, the audio
path or the practice screen layout.

## Serving it over HTTPS

`getUserMedia` and service workers both need a secure context. `localhost`
counts; a plain `http://<lan-ip>` does not, and the microphone will be denied
with no useful error.

**On the machine serving it:**

```sh
pnpm cert                 # writes .certs/{key,cert}.pem via Tailscale
PIANO_DEV_HOST=<your-tailscale-host> pnpm dev
```

`pnpm dev` serves at `https://<PIANO_DEV_HOST>:5273`. A Tailscale-issued
certificate is already trusted on devices signed into the same tailnet, so the
phone gets a clean padlock with nothing to accept.

For the production bundle (what actually gets installed — the service worker
only exists in a build):

```sh
pnpm build
pnpm serve                # preview server, https://<PIANO_DEV_HOST>:5274
```

Check which build you are testing before you spend a session on it: open the
practice screen, tap the 🐞, and read the `build <sha>` line. It must match
`git rev-parse --short HEAD`. **A service worker serves the previous bundle on
the reload that installs the new one**, so the first reload after a deploy still
runs old code — that has already cost a full debugging round.

## iPhone (Safari)

Safari is the only browser on iOS that can install a PWA; Chrome and Firefox on
iOS are Safari with a different shell and cannot.

1. **Install.** Open the URL in **Safari itself** — not a link tapped from
   Messages, Mail or Facebook, which opens a webview with no microphone. Share →
   _Add to Home Screen_. Expect the piano icon on the dark background, not a
   screenshot of the page, and the name **Piano**.
2. **Cold start offline.** Launch once online so the worker caches. Then enable
   Airplane Mode, force-quit the app (swipe up from the app switcher) and reopen
   from the home screen. Expect the shelf with your pieces. Open one: the score
   must render. The catalogue and any imported score are cached; a piece never
   opened online may not be.
3. **Microphone permission.** Open a piece → Start. Expect the system prompt on
   first run, then "Starting microphone…" with a moving level meter. If instead
   you get a message about the browser not reaching the microphone, you are in an
   embedded browser — reopen in Safari.
4. **Ringer switch.** Set the side switch to silent and tap **Listen**. It must
   still play: audio is routed through a media element for exactly this reason.
   iOS mutes Web Audio when the ringer is off and reports nothing.
5. **Pitch detection and latency.** Prop the phone on the music desk and play the
   first line. The cursor should move with the note, not after it — on the order
   of a tenth of a second, not half a second. Play a wrong note: the cursor must
   _hold_, not skip. Then talk near it without playing for a minute: the cursor
   must not move at all and the fumble count must stay at zero.
6. **Imported-score persistence.** Import a score (Library → Import), force-quit,
   reopen. It must still be listed and openable. Note the boundary below.
7. **Orientation and layout.** Rotate to landscape mid-session: the score should
   reflow and the practice rail stay reachable. Check the notch does not crop the
   staff. In the setup panel all four speeds — 50/65/80/100% — and both Listen
   and Start must be fully visible, not clipped at the right edge.
8. **Update behaviour.** With a practice session running, deploy a new build and
   wait. **Nothing may happen**: no reload, no interruption. Leave practice and
   an unobtrusive "A new version is ready" bar appears at the bottom. Tap
   _Update_ and it reloads into the new build — confirm via the 🐞 build line.

## Android (Chrome)

1. **Install.** Open the URL in Chrome → menu → _Install app_ (or _Add to Home
   screen_). Expect the maskable icon filling the platform shape rather than a
   white square letterboxed inside it, and a splash screen in the app's own dark
   colour, not white.
2. **Cold start offline.** Launch online once, enable Airplane Mode, swipe the
   app away from Recents, reopen. Expect the shelf and a piece that opens.
3. **Microphone permission.** Start a piece; allow the prompt. Chrome remembers
   per-origin, so a denial sticks — clear it under site settings if you need to
   retest the first-run path.
4. **Pitch detection and latency.** As iPhone step 5. Android audio input latency
   varies far more by device than iOS; if the cursor lags badly, capture a
   recording (🐞 → Debug → Record) rather than guessing, and replay it with
   `pnpm replay`.
5. **Imported-score persistence.** As iPhone step 6.
6. **Orientation and layout.** As iPhone step 7. Also check the gesture-navigation
   bar does not sit on top of the in-play controls.
7. **Update behaviour.** As iPhone step 8.

## Where the storage boundary actually is

Everything is kept in `localStorage`, per origin, on that one device. There is no
account and nothing is uploaded.

- **Progress and settings** are a few KB of counters and can be re-earned.
- **Imported scores** are the exception: MusicXML runs from tens of KB to a
  megabyte or more, and they are the one thing a player cannot recreate by
  playing again. They are also what will hit the ceiling first.
- **The ceiling is roughly 5 MB per origin** on both Safari and Chrome, shared
  across everything the app stores. A save that would exceed it throws and the
  import reports _"no room left on this device — remove an imported piece
  first"_. The library is left exactly as it was; nothing is silently dropped.
- **A damaged record does not take its neighbours with it.** Reads keep every
  usable score and skip the rest, so one bad entry costs one piece.
- **Clearing site data erases all of it**, as does deleting the installed app on
  some platforms. Progress → _Export_ writes a backup file; _Import_ restores it.
  That is the only migration path between devices.

Not covered here, and worth knowing: iOS evicts the storage of installed web apps
after roughly **seven days without use**. Practising weekly is enough to keep it;
a month away is not, and the export file is the answer.
