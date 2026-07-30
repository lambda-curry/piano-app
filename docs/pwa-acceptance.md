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

## Safe areas, in the installed app

These only reproduce **installed** — in a browser tab the toolbars occupy the
inset area and hide the bug. Add to Home Screen first, then launch from there.

`src/ui/safearea.browser.test.tsx` covers the same ground with simulated insets
(portrait 47/34, landscape 44 a side), so what is left here is what a headless
browser cannot judge: whether it looks right, and whether the screen is
comfortable to use with a thumb.

1. **Portrait, top.** The title and the top-right action must sit clear below the
   status bar, not tucked under it. The score itself is allowed to bleed to the
   edges — that is deliberate.
2. **Portrait, bottom.** The home indicator must not overlap the setup panel's
   buttons. Swipe up from the very bottom: it should trigger the system gesture,
   not press Start.
3. **Landscape, both sides.** Rotate. The notch takes a whole side — the practice
   rail must not have any control under it, and the score may pass beneath. Check
   both rotations; the notch swaps sides and only one of them is usually tested.
4. **The way out.** In landscape, the **Library** handle at the top of the rail
   must be fully visible and comfortably tappable — at least 44×44pt. It sits
   nearest the hardware edge and is the control you want when something is wrong.
5. **Floating controls in play.** Start a piece and tap to reveal the controls.
   The bar must sit above the home indicator, and every control must be reachable
   by scrolling it horizontally.
6. **Zoom is not disabled.** Pinch the score. It must zoom — `maximum-scale` was
   removed for exactly this reason, and someone reading small notation is the
   person who most needs it.
7. **Toolbar-height changes.** In a browser tab (not installed), scroll so
   Safari's toolbars collapse and expand. Bottom controls must stay put and stay
   reachable: the layout uses `dvh`, which tracks the visible viewport, where
   `100vh` is the largest it ever gets.

## Microphone startup, and getting it back

The installed app and the Safari tab keep **separate** microphone permissions
for the same site. Granting it in Safari does nothing for the installed app, and
an install can be sitting on a refusal made months ago in a single tap.

Starting is now three bounded steps rather than one open-ended one, so a failure
says which:

- **"Waiting for microphone…"** — the permission request is out. On a first run
  this is where iOS shows its prompt.
- **"Starting audio…"** — permission is in; the audio clock and the capture
  worklet are coming up.
- An error with **Try again** — one of those did not finish. Retrying is a tap of
  its own on purpose: iOS grants both the microphone and the audio clock against
  a user gesture, so a retry the app started by itself would fail exactly where
  the first attempt did.

**To check it:**

1. Install fresh, open a piece, press Start. Expect the system prompt, then the
   level meter moving. Neither wording should persist for more than a few
   seconds after you answer.
2. Refuse the prompt. Expect a specific message and a **Try again** button — not
   a spinner, and not silence.
3. Force-quit the app while "Waiting for microphone…" is showing, reopen, and
   start again. It must ask cleanly rather than inheriting the abandoned attempt.
4. Background the app mid-session for a minute, return, and start a new run. A
   stale track or a suspended context from before must not stall it.

**If it is stuck refused**, in rough order of how disruptive they are:

- Look for the installed app in **Settings** — recent iOS lists installed web
  apps there with their own Microphone toggle.
- Otherwise **remove it from the Home Screen and add it again**. This resets the
  install's permissions. It also clears its storage, so export progress first
  (Progress → Export).
- In Safari the equivalent is **Settings → Safari → Advanced → Website Data**,
  but note again that this does not touch the installed app's permission.

## Live update, end to end

The one behaviour that cannot be checked without two builds. Do this against the
alpha, with the app **installed**.

1. Open the installed app and start a practice run. Leave it running.
2. Deploy a new build (see the HTTPS section above — building into `dist` while
   `pnpm serve` is running is the deploy).
3. **Watch the running session.** Nothing may happen: no reload, no flicker, no
   interruption. This is the whole point — a reload here loses the take.
4. Leave practice. An **Update available — Refresh to update** bar appears at the
   bottom, clear of the home indicator.
5. Tap **Refresh**. The app reloads **once** and comes back on the new build.
   Confirm via the 🐞 build line: it must equal the new `git rev-parse --short
HEAD`.
6. Watch for a second reload in the next few seconds. There must not be one — a
   worker claiming other tabs can fire `controllerchange` again, and that path is
   guarded.

If the bar never appears, the worker did not see an update: check that the build
actually changed `sw.js`, and remember that an installed PWA may hold the old
worker until it is fully quit and relaunched.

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
