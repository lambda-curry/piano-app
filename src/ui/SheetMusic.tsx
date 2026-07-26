// OSMD wrapper.
//
// OSMD is imperative and owns its DOM, so it lives behind a ref and is driven by
// effects rather than re-rendered. Re-rendering a score is expensive, so the
// score is loaded once per piece and only the cursor moves after that.

import { useEffect, useRef, useState } from 'react';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { buildTimeline, type ScoreTimeline } from '../score/model';
import { toMusicXML, type PieceSource } from '../score/musicxml';

interface Props {
  piece: PieceSource;
  /** Step index to place the cursor on; -1 hides it. */
  cursorStep: number;
  onReady: (timeline: ScoreTimeline) => void;
  onError: (message: string) => void;
}

export function SheetMusic({ piece, cursorStep, onReady, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const osmd = useRef<OpenSheetMusicDisplay | null>(null);
  const stepRef = useRef(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    let cancelled = false;
    setLoading(true);

    const instance = new OpenSheetMusicDisplay(el, {
      autoResize: true,
      drawTitle: false,
      drawComposer: false,
      drawPartNames: false,
      followCursor: true,
      // The sheet area is deliberately light — notation is far more legible
      // dark-on-light — so the music must be dark, not the app's text colour.
      defaultColorMusic: '#12161c',
      cursorsOptions: [{ type: 0, color: '#4b9fff', alpha: 0.35, follow: true }],
    });

    instance
      .load(toMusicXML(piece))
      .then(() => {
        if (cancelled) return;
        instance.zoom = 0.85;
        instance.render();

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
    // Reloading on anything but the piece would throw away the rendered score.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [piece.id]);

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
  }, [cursorStep, loading]);

  return (
    <div className="sheet">
      {loading && <div className="sheet-loading">Loading score…</div>}
      <div ref={host} className="sheet-host" />
    </div>
  );
}
