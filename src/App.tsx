import { lazy, Suspense, useState } from 'react';
import { LibraryScreen } from './ui/LibraryScreen';
import { ProgressScreen } from './ui/ProgressScreen';
import { ImportPanel } from './ui/ImportPanel';
import { CatalogueScreen } from './ui/CatalogueScreen';
import { ShelfScreen } from './ui/ShelfScreen';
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
  // Bumped whenever the set of pieces changes, so the library rebuilds its list.
  const [libraryNonce, setLibraryNonce] = useState(0);
  const refreshLibrary = () => setLibraryNonce((n) => n + 1);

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
            refreshLibrary();
            setScreen({ name: 'shelf' });
          }}
        />
      </Suspense>
    );
  }

  if (screen.name === 'progress') {
    return <ProgressScreen onBack={() => setScreen({ name: 'shelf' })} />;
  }

  if (screen.name === 'catalogue') {
    return (
      <CatalogueScreen onAdded={refreshLibrary} onClose={() => setScreen({ name: 'library' })} />
    );
  }

  if (screen.name === 'import') {
    return (
      <ImportPanel
        onImported={() => {
          refreshLibrary();
          setScreen({ name: 'library' });
        }}
        onClose={() => setScreen({ name: 'library' })}
      />
    );
  }

  if (screen.name === 'library') {
    return (
      <LibraryScreen
        onPick={(piece) => setScreen({ name: 'practice', piece })}
        onImport={() => setScreen({ name: 'import' })}
        onBrowse={() => setScreen({ name: 'catalogue' })}
        onShelfView={() => setScreen({ name: 'shelf' })}
        onChanged={refreshLibrary}
        nonce={libraryNonce}
      />
    );
  }

  return (
    <ShelfScreen
      onPick={(piece) => setScreen({ name: 'practice', piece })}
      onLibrary={() => setScreen({ name: 'library' })}
      onProgress={() => setScreen({ name: 'progress' })}
      onChanged={refreshLibrary}
      nonce={libraryNonce}
    />
  );
}
