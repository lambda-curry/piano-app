import { useState } from 'react';
import { LibraryScreen } from './ui/LibraryScreen';
import { PracticeScreen } from './ui/PracticeScreen';
import { ProgressScreen } from './ui/ProgressScreen';
import type { PieceSource } from './score/musicxml';

type Screen = { name: 'library' } | { name: 'practice'; piece: PieceSource } | { name: 'progress' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'library' });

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

  return (
    <LibraryScreen
      onPick={(piece) => setScreen({ name: 'practice', piece })}
      onProgress={() => setScreen({ name: 'progress' })}
    />
  );
}
