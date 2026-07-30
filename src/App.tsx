import { lazy, Suspense, useState } from 'react';
import { LibraryScreen } from './ui/LibraryScreen';
import { ProgressScreen } from './ui/ProgressScreen';
import { ImportPanel } from './ui/ImportPanel';
import { CatalogueScreen } from './ui/CatalogueScreen';
import { ShelfScreen } from './ui/ShelfScreen';
import { UpdateBanner } from './ui/UpdateBanner';
import type { PlayablePiece } from './score/piece';

/**
 * The notation renderer is most of the app's JavaScript, and four of the six
 * screens never draw a stave. Loading it with the practice screen keeps that
 * weight off opening the app, browsing the library or reading progress — which
 * is what someone does first, on whatever connection they have.
 */
const PracticeScreen = lazy(() =>
  import('./ui/PracticeScreen').then((m) => ({ default: m.PracticeScreen })),
);

type Screen =
  | { name: 'shelf' }
  | { name: 'library' }
  | { name: 'practice'; piece: PlayablePiece }
  | { name: 'progress' }
  | { name: 'import' }
  | { name: 'catalogue' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'shelf' });

  // Rendered alongside every screen; it decides for itself whether this is a
  // moment when a reload would be acceptable, and shows nothing during practice.
  const banner = <UpdateBanner screen={screen.name} />;

  if (screen.name === 'practice') {
    return (
      <Suspense
        fallback={
          <div className="grid h-full place-items-center bg-paper font-title text-sm text-paper-ink-muted">
            Opening the score…
          </div>
        }
      >
        <PracticeScreen
          // Remounting per piece keeps OSMD and the audio graph from leaking
          // between sessions.
          key={screen.piece.id}
          piece={screen.piece}
          onExit={() => {
            setScreen({ name: 'shelf' });
          }}
        />
      </Suspense>
    );
  }

  if (screen.name === 'progress') {
    return (
      <>
        {banner}
        <ProgressScreen onBack={() => setScreen({ name: 'shelf' })} />
      </>
    );
  }

  if (screen.name === 'catalogue') {
    return (
      <>
        {banner}
        <CatalogueScreen onAdded={() => {}} onClose={() => setScreen({ name: 'library' })} />
      </>
    );
  }

  if (screen.name === 'import') {
    return (
      <>
        {banner}
        <ImportPanel
          onImported={() => {
            setScreen({ name: 'library' });
          }}
          onClose={() => setScreen({ name: 'library' })}
        />
      </>
    );
  }

  if (screen.name === 'library') {
    return (
      <>
        {banner}
        <LibraryScreen
          onPick={(piece) => setScreen({ name: 'practice', piece })}
          onImport={() => setScreen({ name: 'import' })}
          onBrowse={() => setScreen({ name: 'catalogue' })}
          onShelfView={() => setScreen({ name: 'shelf' })}
          onChanged={() => {}}
        />
      </>
    );
  }

  return (
    <>
      {banner}
      <ShelfScreen
        onPick={(piece) => setScreen({ name: 'practice', piece })}
        onLibrary={() => setScreen({ name: 'library' })}
        onProgress={() => setScreen({ name: 'progress' })}
        onChanged={() => {}}
      />
    </>
  );
}
