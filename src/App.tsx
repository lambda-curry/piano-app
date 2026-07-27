import { useState } from 'react';
import { LibraryScreen } from './ui/LibraryScreen';
import { PracticeScreen } from './ui/PracticeScreen';
import { ProgressScreen } from './ui/ProgressScreen';
import { ImportPanel } from './ui/ImportPanel';
import { CatalogueScreen } from './ui/CatalogueScreen';
import { ShelfScreen } from './ui/ShelfScreen';
import type { PlayablePiece } from './score/piece';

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
    );
  }

  if (screen.name === 'progress') {
    return <ProgressScreen onBack={() => setScreen({ name: 'shelf' })} />;
  }

  if (screen.name === 'catalogue') {
    return (
      <CatalogueScreen
        onAdded={refreshLibrary}
        onClose={() => setScreen({ name: 'library' })}
      />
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
