import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { applyTheme, loadTheme } from './design/theme';
import './design/fonts';
import './design/app.css';

// Before the first paint, so a stored theme never shows up as a flash of the
// default one.
applyTheme(loadTheme());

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
