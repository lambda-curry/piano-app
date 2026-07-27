import { useState } from 'react';
import { LibraryScreen } from './ui/LibraryScreen';
import { PracticeScreen } from './ui/PracticeScreen';
import { ProgressScreen } from './ui/ProgressScreen';
import { ImportPanel } from './ui/ImportPanel';
import { CatalogueScreen } from './ui/CatalogueScreen';
import type { PlayablePiece } from './score/piece';

type Screen =
  | { name: 'library' }
  | { name: 'practice'; piece: PlayablePiece }
  | { name: 'progress' }
  | { name: 'import' }
  | { name: 'catalogue' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'library' });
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
        onExit={() => setScreen({ name: 'library' })}
      />
    );
  }

  if (screen.name === 'progress') {
    return <ProgressScreen onBack={() => setScreen({ name: 'library' })} />;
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

  return (
    <LibraryScreen
      onPick={(piece) => setScreen({ name: 'practice', piece })}
      onProgress={() => setScreen({ name: 'progress' })}
      onImport={() => setScreen({ name: 'import' })}
      onBrowse={() => setScreen({ name: 'catalogue' })}
      onChanged={refreshLibrary}
      nonce={libraryNonce}
    />
  );
}
