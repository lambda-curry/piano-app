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
import { buildTimeline, type ScoreTimeline } from '../score/model';
import { toMusicXML, type PieceSource } from '../score/musicxml';

export type SheetLayout = 'paginated' | 'scroll';

interface Props {
  piece: PieceSource;
  layout: SheetLayout;
  /**
   * Size adjustment *relative* to an auto-fit baseline. The baseline scales the
   * staff to the screen height, which is what actually varies between phones and
   * orientations; this multiplier is just personal preference on top of it.
   */
  zoom: number;
  /** Step index to place the cursor on; -1 hides it. */
  cursorStep: number;
  onReady: (timeline: ScoreTimeline) => void;
  onError: (message: string) => void;
}

/** Fraction of the viewport kept behind the cursor, so the rest is read-ahead. */
const LEAD_FRACTION = 0.28;

/** Share of the stage height a single system should occupy when auto-fitted. */
const FIT_TARGET = 0.62;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function SheetMusic({ piece, layout, zoom, cursorStep, onReady, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const osmd = useRef<OpenSheetMusicDisplay | null>(null);
  const stepRef = useRef(0);
  const [loading, setLoading] = useState(true);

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

      const natural = box.querySelector('svg')?.getBoundingClientRect().height ?? 0;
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
      defaultColorMusic: '#12161c',
      cursorsOptions: [{ type: 0, color: '#4b9fff', alpha: 0.35, follow: layout === 'paginated' }],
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
      .load(toMusicXML(piece))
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

  // Drive the cursor by stepping it, since OSMD has no absolute seek.
  useEffect(() => {
    const instance = osmd.current;
    if (!instance || loading || cursorStep < 0) return;

    const cursor = instance.cursor;
    if (cursorStep < stepRef.current) {
      cursor.reset();
      stepRef.current = 0;
    }
    while (stepRef.current < cursorStep && !cursor.Iterator.EndReached) {
      cursor.next();
      stepRef.current++;
    }
    cursor.show();

    // Keep the cursor near the left so the bulk of the visible staff is what
    // comes next. OSMD's own followCursor centres it, which halves read-ahead.
    const box = scroller.current;
    const marker = cursor.cursorElement;
    if (layout === 'scroll' && box && marker) {
      // Assigning scrollLeft rather than scrollTo({behavior:'smooth'}): the
      // animated form silently does nothing in some engines, whereas CSS
      // scroll-behavior animates this assignment where it's supported and
      // simply jumps where it isn't. Either way the scroll actually happens.
      const target = marker.offsetLeft - box.clientWidth * LEAD_FRACTION;
      box.scrollLeft = Math.max(0, target);
    }
  }, [cursorStep, loading, layout]);

  return (
    <div className={`sheet sheet-${layout}`} ref={scroller}>
      {loading && <div className="sheet-loading">Loading score…</div>}
      <div ref={host} className="sheet-host" />
    </div>
  );
}
