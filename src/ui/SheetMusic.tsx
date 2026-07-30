// OSMD wrapper.
//
// OSMD is imperative and owns its DOM, so it lives behind a ref and is driven by
// effects rather than re-rendered. Re-rendering a score is expensive, so the
// score is loaded once per piece and only the cursor moves after that.
//
// Two layouts, because reading music is a left-to-right activity and the
// disruptive moment is the line break, not the screen edge:
//
//   paginated — conventional wrapped systems. Familiar, matches printed music.
//   scroll    — one continuous staff that scrolls horizontally, keeping the
//               cursor at the left third so most of the visible staff is music
//               she hasn't played yet. No line breaks at all. This is what
//               flowkey, Simply Piano and Synthesia all converged on.

import { useCallback, useEffect, useRef, useState } from 'react';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { buildTimeline, HALFTONE_TO_MIDI, type ScoreTimeline } from '../score/model';
import { midiToName } from '../audio/lite';
import type { PlayablePiece } from '../score/piece';
import type { StepOutcome } from '../engine/matcher';

export type SheetLayout = 'paginated' | 'scroll';

/**
 * How "where am I" is expressed. A bar drawn across the staff is the default
 * everywhere (MuseScore, OSMD) but it covers the notation she is trying to read,
 * so the alternatives put the state on the notes themselves.
 */
export type CursorStyle = 'bar' | 'playhead' | 'spotlight' | 'highlight';

export const CURSOR_STYLES: { id: CursorStyle; label: string; blurb: string }[] = [
  { id: 'bar', label: 'Band', blurb: 'Translucent bar across the staff (the default everywhere)' },
  {
    id: 'playhead',
    label: 'Playhead',
    blurb: 'Thin line, like a DAW — notes colour as you play them',
  },
  {
    id: 'spotlight',
    label: 'Spotlight',
    blurb: 'No line at all; the next notes glow, played notes fade back',
  },
  { id: 'highlight', label: 'Highlighter', blurb: 'Soft rounded wash behind the current beat' },
];

interface Props {
  piece: PlayablePiece;
  layout: SheetLayout;
  /**
   * Size adjustment *relative* to an auto-fit baseline. The baseline scales the
   * staff to the screen height, which is what actually varies between phones and
   * orientations; this multiplier is just personal preference on top of it.
   */
  zoom: number;
  cursorStyle: CursorStyle;
  /**
   * What happened at each step, so the score carries the history of the run:
   * fumbles stay visible where they happened, corrections read differently from
   * mistakes left behind, and notes never played show as outlines.
   */
  outcomes: Map<number, StepOutcome>;
  /** Step index to place the cursor on; -1 hides it. */
  cursorStep: number;
  /**
   * Pitches to name on the staff right now.
   *
   * Meant for notes being met for the first time. A letter over every note is a
   * score you read the letters off, which is the opposite of learning to read
   * it — so this is expected to be a shrinking set, not a display mode.
   */
  labelPitches?: number[];
  onReady: (timeline: ScoreTimeline) => void;
  onError: (message: string) => void;
}

/** Fraction of the viewport kept behind the cursor, so the rest is read-ahead. */
const LEAD_FRACTION = 0.28;

/** Share of the stage height a single system should occupy when auto-fitted. */
const FIT_TARGET = 0.62;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Read a design token as a literal colour.
 *
 * OSMD writes colours into SVG attributes, so it cannot be handed a `var()` —
 * the value has to be resolved at paint time. Read on each render rather than
 * captured at import, so switching theme repaints the score in the new palette
 * instead of stranding the notation in the old one.
 */
const token = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const currentColour = () => token('--accent', '#c9a678');
/** Played notes recede rather than disappear — the eye should be pulled forward. */
const playedColour = () => token('--mark-known', '#1a1512');

/**
 * Colour per outcome. A fumble left behind and a fumble later repaired should
 * not look the same — the second is progress, and the score is the natural place
 * to see where the hard bits were.
 */
const outcomeColour = (outcome: StepOutcome): string =>
  ({
    correct: playedColour(),
    wrong: token('--mark-fumbled', '#b3462f'),
    corrected: token('--mark-worked', '#8a7d67'),
    missed: token('--mark-unplayed', '#d8cdb6'),
  })[outcome];

/**
 * Time constant for the scroll follower. Smaller feels tighter but twitchier;
 * ~190ms tracks a moving target without visible lag or overshoot.
 */
const FOLLOW_TAU_MS = 190;

export function SheetMusic({
  piece,
  layout,
  zoom,
  cursorStyle,
  outcomes,
  cursorStep,
  labelPitches = [],
  onReady,
  onError,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const osmd = useRef<OpenSheetMusicDisplay | null>(null);
  const stepRef = useRef(0);
  const currentEls = useRef<SVGGElement[]>([]);
  /** Step index -> its note elements, so a later correction can recolour it. */
  const stepEls = useRef(new Map<number, SVGGElement[]>());
  const targetX = useRef(0);
  const rafId = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);

  /**
   * Continuous scroll follower.
   *
   * Animating to a fresh target on every note makes the score lurch: each note
   * restarts an animation, so motion is a series of discrete hops. Instead the
   * viewport continuously chases a target that moves as she plays. Speed then
   * falls out of her tempo for free — play faster and the target runs ahead so
   * the scroll accelerates; pause and it coasts to a stop — without ever
   * estimating a BPM.
   */
  const follow = useCallback(() => {
    if (rafId.current !== null) return;
    let last = performance.now();

    /**
     * rAF is the right clock — vsync-aligned and it idles with the tab — but it
     * is silently suppressed in some contexts, and a scroll that simply never
     * moves is a much worse failure than a slightly less smooth one. So each
     * frame is requested from rAF with a timer as a watchdog, whichever arrives
     * first winning.
     */
    const schedule = (fn: (t: number) => void) => {
      let done = false;
      const run = (t: number) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        cancelAnimationFrame(raf);
        fn(t);
      };
      const raf = requestAnimationFrame(run);
      const timer = window.setTimeout(() => run(performance.now()), 40);
      rafId.current = raf;
    };

    const tick = (now: number) => {
      const box = scroller.current;
      // Clamp dt so a backgrounded tab doesn't resume with one huge jump.
      const dt = Math.min(64, Math.max(1, now - last));
      last = now;

      if (!box) {
        rafId.current = null;
        return;
      }

      const diff = targetX.current - box.scrollLeft;
      if (Math.abs(diff) < 0.5) {
        box.scrollLeft = targetX.current;
        rafId.current = null; // Settled: stop burning frames until it moves again.
        return;
      }

      // Exponential approach, framed in dt so it behaves the same at any refresh rate.
      box.scrollLeft += diff * (1 - Math.exp(-dt / FOLLOW_TAU_MS));
      schedule(tick);
    };

    schedule(tick);
  }, []);

  useEffect(
    () => () => {
      if (rafId.current !== null) cancelAnimationFrame(rafId.current);
      rafId.current = null;
    },
    [],
  );

  /**
   * Paint state onto the notes themselves.
   *
   * VexFlow writes explicit fill/stroke attributes on each path, which beat any
   * inherited CSS, so the colour has to be set per element. Stems are drawn with
   * fill="none" and must stay that way — filling them turns a stem into a blob —
   * so only attributes that were already a colour get recoloured. Originals are
   * stashed on the node so the state can be undone exactly.
   */
  /**
   * Write a note's letter above its head, in the score's own coordinates.
   *
   * Added into the note's group so it inherits the staff's transforms — the
   * alternative is tracking scroll and zoom by hand to keep a floating label
   * over a moving notehead.
   */
  const nameNote = (el: SVGGElement, midi: number) => {
    if (el.querySelector('.note-name')) return;

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('class', 'note-name');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('y', '-26');
    text.setAttribute('font-size', '15');
    text.setAttribute('font-weight', '600');
    text.setAttribute('fill', currentColour());
    text.textContent = midiToName(midi).replace(/\d+$/, '');
    el.append(text);
  };

  const tint = (root: Element, colour: string | null) => {
    root.querySelectorAll('path, rect, text, ellipse').forEach((node) => {
      const el = node as SVGElement & { dataset: DOMStringMap };
      for (const attr of ['fill', 'stroke'] as const) {
        const key = `orig${attr}`;
        if (el.dataset[key] === undefined) {
          el.dataset[key] = el.getAttribute(attr) ?? '';
        }
        const original = el.dataset[key];
        if (!original || original === 'none') continue;
        el.setAttribute(attr, colour ?? original);
      }
    });
  };

  const paintNotes = useCallback(
    (instance: OpenSheetMusicDisplay, reset: boolean) => {
      const box = scroller.current;
      if (!box) return;

      // 'bar' is the untouched baseline: the band alone carries the position.
      const colour = cursorStyle === 'bar' ? null : currentColour();
      const played = cursorStyle === 'bar' ? null : playedColour();

      if (reset) {
        box.querySelectorAll('.note-name').forEach((el) => el.remove());
        box.querySelectorAll('.note-current, .note-played').forEach((el) => {
          el.classList.remove('note-current', 'note-played');
          tint(el, null);
        });
        currentEls.current = [];
        stepEls.current.clear();
      }

      // Whatever was current has now been played. Colour it by what actually
      // happened there, not merely "played".
      if (currentEls.current.length) stepEls.current.set(stepRef.current - 1, currentEls.current);
      const leaving = outcomesRef.current.get(stepRef.current - 1);
      for (const el of currentEls.current) {
        el.classList.remove('note-current');
        el.classList.add('note-played');
        el.querySelector('.note-name')?.remove();
        tint(el, played === null ? null : outcomeColour(leaving ?? 'correct'));
      }

      const next: SVGGElement[] = [];
      const toName = new Set(labelsRef.current);
      for (const gnote of instance.cursor.GNotesUnderCursor()) {
        const el = (gnote as unknown as { getSVGGElement?: () => SVGGElement }).getSVGGElement?.();
        if (!el) continue;
        el.classList.remove('note-played');
        el.classList.add('note-current');
        tint(el, colour);

        const halfTone = (gnote as unknown as { sourceNote?: { halfTone?: number } }).sourceNote
          ?.halfTone;
        if (halfTone !== undefined && toName.has(halfTone + HALFTONE_TO_MIDI)) {
          nameNote(el, halfTone + HALFTONE_TO_MIDI);
        }

        next.push(el);
      }
      currentEls.current = next;
    },
    [cursorStyle],
  );

  /**
   * Scale the staff to the screen rather than to a fixed number.
   *
   * A single system has a fixed natural height, but the space available for it
   * varies hugely — portrait vs landscape, phone vs tablet. Auto-fitting means
   * the music is the right size everywhere by default, and the A± control only
   * has to express preference, not compensate for the device.
   */
  const applyZoom = useCallback(
    (instance: OpenSheetMusicDisplay) => {
      const box = scroller.current;
      if (!box) {
        instance.zoom = zoom;
        instance.render();
        return;
      }

      instance.zoom = 1;
      instance.render();

      // This instance's own drawing, not whatever SVG happens to be first in the
      // box: during a layout change there can be two, and the stale one is the
      // one that answers.
      const drawn = host.current?.querySelector('svg');
      const natural = drawn?.getBoundingClientRect().height ?? 0;
      const available = box.clientHeight;

      if (natural > 0 && available > 0) {
        // Paginated wants several systems stacked, so don't inflate to fill.
        const target = available * (layout === 'scroll' ? FIT_TARGET : 1);
        const auto = clamp(target / natural, 0.3, 2.5);
        instance.zoom = clamp(auto * zoom, 0.25, 3);
        instance.render();
      }

      instance.cursor.show();
    },
    [layout, zoom],
  );

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    let cancelled = false;
    setLoading(true);

    // Start from an empty host.
    //
    // The previous instance's SVG could still be here when the new one measures
    // itself to auto-fit, and the fit then scaled the new layout against the old
    // one's height. Toggling between one-line and wrapped compounded it every
    // time — one long line shrank to a fifth of its size over four toggles.
    el.replaceChildren();

    const instance = new OpenSheetMusicDisplay(el, {
      // autoResize fights a horizontally-scrolling container, which has no
      // stable width to resize to.
      autoResize: layout === 'paginated',
      drawTitle: false,
      drawComposer: false,
      drawPartNames: false,
      // In scroll mode we position the viewport ourselves, keeping the cursor
      // left-of-centre. OSMD's own follow does a minimal scroll that leaves the
      // cursor at the right edge — i.e. almost no read-ahead — and the two
      // fight each other.
      followCursor: layout === 'paginated',
      renderSingleHorizontalStaffline: layout === 'scroll',
      // The sheet area is deliberately light — notation is far more legible
      // dark-on-light — so the music must be dark, not the app's text colour.
      defaultColorMusic: token('--paper-ink', '#1a1512'),
      cursorsOptions: [
        {
          type: 0,
          color: token('--accent', '#c9a678'),
          alpha: 0.35,
          follow: layout === 'paginated',
        },
      ],
    });

    // OSMD lays out a full printed page, leaving a tall blank region below the
    // music. On a phone that empty space is the whole screen, so trim the page
    // margins down to what a screen actually needs.
    const rules = instance.EngravingRules;
    rules.PageTopMargin = 1;
    rules.PageBottomMargin = layout === 'scroll' ? 0.5 : 2;
    rules.PageLeftMargin = 1;
    rules.PageRightMargin = 1;
    rules.CompactMode = layout === 'scroll';

    instance
      .load(piece.xml)
      .then(() => {
        if (cancelled) return;
        applyZoom(instance);

        const timeline = buildTimeline(instance, piece.tempo);
        instance.cursor.show();

        osmd.current = instance;
        stepRef.current = 0;
        setLoading(false);
        onReady(timeline);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('[sheet] load failed', err);
        onError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
      try {
        instance.cursor?.hide();
        instance.clear();
      } catch {
        // OSMD throws if it was never fully initialised; nothing to clean up.
      }
      osmd.current = null;
    };
    // Reloading on anything but the piece or layout would throw away the score.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [piece.id, layout]);

  // Re-render at the new size without reloading the score.
  useEffect(() => {
    const instance = osmd.current;
    if (!instance || loading) return;
    applyZoom(instance);
    // Stepping the cursor back to where it was is cheaper than reloading.
    const cursor = instance.cursor;
    cursor.reset();
    for (let i = 0; i < stepRef.current && !cursor.Iterator.EndReached; i++) cursor.next();
    cursor.show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  // Outcomes arrive after the fact — a correction upgrades a note the cursor has
  // long since passed — so repaint whenever they change rather than only on move.
  const outcomesRef = useRef(outcomes);
  const labelsRef = useRef<number[]>(labelPitches);
  labelsRef.current = labelPitches;
  useEffect(() => {
    outcomesRef.current = outcomes;
    if (cursorStyle === 'bar') return;
    for (const [step, els] of stepEls.current) {
      const outcome = outcomes.get(step);
      if (!outcome) continue;
      for (const el of els) tint(el, outcomeColour(outcome));
    }
  }, [outcomes, cursorStyle]);

  // Drive the cursor by stepping it, since OSMD has no absolute seek.
  useEffect(() => {
    const instance = osmd.current;
    if (!instance || loading || cursorStep < 0) return;

    const cursor = instance.cursor;
    const rewound = cursorStep < stepRef.current;
    if (rewound) {
      cursor.reset();
      stepRef.current = 0;
    }
    while (stepRef.current < cursorStep && !cursor.Iterator.EndReached) {
      cursor.next();
      stepRef.current++;
    }
    cursor.show();
    paintNotes(instance, rewound);

    // Keep the cursor near the left so the bulk of the visible staff is what
    // comes next. OSMD's own followCursor centres it, which halves read-ahead.
    const box = scroller.current;
    const marker = cursor.cursorElement;
    if (layout === 'scroll' && box && marker) {
      targetX.current = Math.max(0, marker.offsetLeft - box.clientWidth * LEAD_FRACTION);
      follow();
    }
  }, [cursorStep, loading, layout, paintNotes, follow]);

  return (
    <div className={`sheet sheet-${layout} cur-${cursorStyle}`} ref={scroller}>
      {loading && <div className="sheet-loading">Loading score…</div>}
      <div ref={host} className="sheet-host" />
    </div>
  );
}
