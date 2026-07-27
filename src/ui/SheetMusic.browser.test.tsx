// The notation renderer, in a real browser.
//
// Two failures here are worse than anywhere else in the app, because neither
// announces itself. A score that silently loses a measure means the player is
// never asked for those notes — a stray <direction> without its required
// <direction-type> cost a whole measure once, with no error anywhere. And a
// cursor that drifts from the matcher means the highlighted note is not the note
// being graded, which reads to the player as the app having stopped listening.
//
// Neither can be caught outside a browser: happy-dom will not lay out an SVG, so
// every measurement below would be zero.

import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SheetMusic } from './SheetMusic';
import { bundledPieces } from '../score/piece';
import type { ScoreTimeline } from '../score/model';
import { applyTheme } from '../design/theme';
import '../design/app.css';

const piece = (id: string) => bundledPieces().find((p) => p.id === id)!;

/** Measures the source file actually contains, counted from its markup. */
const declaredMeasures = (xml: string) => (xml.match(/<measure /g) ?? []).length;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  mounted = null;
  applyTheme('music-desk');
  host = document.createElement('div');
  // OSMD fits the staff to the height it is given, so it needs a real one.
  host.style.cssText = 'width: 874px; height: 402px;';
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Currently mounted score, so the cursor can be moved without remounting. */
let mounted: string | null = null;

const view = (
  id: string,
  cursorStep: number,
  onReady: (t: ScoreTimeline) => void,
  onError: (m: string) => void,
) => (
  <SheetMusic
    piece={piece(id)}
    layout="scroll"
    zoom={1}
    cursorStyle="spotlight"
    outcomes={new Map()}
    cursorStep={cursorStep}
    onReady={onReady}
    onError={onError}
  />
);

/**
 * Move the cursor on the score already on screen.
 *
 * Deliberately not a remount: the renderer reports its timeline once per mount,
 * so remounting to move the cursor would wait forever for a second report.
 */
async function setCursor(step: number): Promise<void> {
  if (!mounted) throw new Error('nothing drawn yet');
  const id = mounted;
  await act(async () => {
    root.render(
      view(
        id,
        step,
        () => {},
        () => {},
      ),
    );
    await new Promise((r) => setTimeout(r, 60));
  });
}

/** Render a score and resolve once the renderer reports its timeline. */
async function draw(id: string, cursorStep = 0): Promise<ScoreTimeline> {
  // A holder rather than two locals: the renderer reports through callbacks, and
  // TypeScript's flow analysis cannot see an assignment made inside one — it
  // narrows the locals to `never` and then objects to its own conclusion.
  const got: { timeline: ScoreTimeline | null; failure: string | null } = {
    timeline: null,
    failure: null,
  };
  mounted = id;

  await act(async () => {
    root.render(
      view(
        id,
        cursorStep,
        (t) => void (got.timeline = t),
        (m) => void (got.failure = m),
      ),
    );
  });

  // Rendering is async inside OSMD; poll rather than guess a delay.
  for (let i = 0; i < 100 && !got.timeline && !got.failure; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  }

  if (got.failure) throw new Error(`renderer reported: ${got.failure}`);
  if (!got.timeline) throw new Error('renderer never reported a timeline');
  return got.timeline;
}

const cursorX = () => {
  const el = host.querySelector<HTMLElement>('#cursorImg-0, img[id^="cursorImg"]');
  return el ? el.getBoundingClientRect().left : null;
};

describe('drawing a score', () => {
  it('draws something', async () => {
    await draw('twinkle');
    const svg = host.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg!.getBoundingClientRect().width).toBeGreaterThan(0);
  });

  it.each(['twinkle', 'ode-to-joy', 'fur-elise'])(
    'keeps every measure of %s that the file declares',
    async (id) => {
      // The silent-drop failure: the renderer skips markup it dislikes and says
      // nothing, so the score comes up short and those notes are never asked for.
      const timeline = await draw(id);
      const rendered = Math.max(...timeline.steps.map((s) => s.measure));
      expect(rendered).toBe(declaredMeasures(piece(id).xml));
    },
  );

  it('asks for notes, not just rests', async () => {
    const timeline = await draw('fur-elise');
    expect(timeline.steps.filter((s) => !s.isRest).length).toBeGreaterThan(0);
  });
});

describe('the cursor', () => {
  it('lands on the first note when a score opens', async () => {
    await draw('twinkle', 0);
    expect(cursorX()).not.toBeNull();
  });

  it('moves forward through a piece that contains rests', async () => {
    // fur-elise carries sixteen rests. The matcher skips them, so its own index
    // is not the number of cursor steps OSMD needs — conflating the two is what
    // once left the highlight behind the note being graded.
    const timeline = await draw('fur-elise', 0);
    const playable = timeline.steps.filter((s) => !s.isRest);

    const seen: number[] = [];
    for (const step of playable.slice(0, 8)) {
      await setCursor(step.index);
      const x = cursorX();
      expect(x).not.toBeNull();
      seen.push(x!);
    }

    // Never goes backwards...
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    // ...and actually moved, rather than being stuck and trivially monotonic.
    expect(seen.at(-1)!).toBeGreaterThan(seen[0]);
  });

  it('advances further for a later step than an earlier one', async () => {
    const timeline = await draw('twinkle', 0);
    const playable = timeline.steps.filter((s) => !s.isRest);

    await setCursor(playable[0].index);
    const first = cursorX()!;
    await setCursor(playable[playable.length - 1].index);
    const last = cursorX()!;

    expect(last).toBeGreaterThan(first);
  });
});
