import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, loadTheme } from './design/theme';
import { setSetting } from './settings';
import { registerServiceWorker } from './pwa/register';
import './design/fonts';
import './design/app.css';

// Before the first paint, so a stored theme never shows up as a flash of the
// default one.
applyTheme(loadTheme());

// ?debug=1 turns on the developer tools in a published build, so a session can
// be recorded from the phone that is actually misbehaving. It persists, and the
// switch to turn it off again is in Progress.
if (new URLSearchParams(location.search).has('debug')) setSetting('debugTools', true);

// ?design=1 renders the design system on its own, so primitives can be reviewed
// against real content without walking the app to find them. Lazy so the
// gallery — which only ever runs in dev — isn't bundled into what ships.
const design = import.meta.env.DEV && new URLSearchParams(location.search).has('design');

const DesignPreview = lazy(() =>
  import('./design/DesignPreview').then((m) => ({ default: m.DesignPreview })),
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {design ? (
      <Suspense fallback={null}>
        <DesignPreview />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);

// After the first render, so registering never delays the score appearing. A
// waiting update is held as an offer rather than applied — see pwa/update.ts.
void registerServiceWorker();
