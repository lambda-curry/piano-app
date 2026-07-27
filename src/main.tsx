import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DesignPreview } from './design/DesignPreview';
import { applyTheme, loadTheme } from './design/theme';
import './design/fonts';
import './design/app.css';

// Before the first paint, so a stored theme never shows up as a flash of the
// default one.
applyTheme(loadTheme());

// ?design=1 renders the design system on its own, so primitives can be reviewed
// against real content without walking the app to find them.
const design = import.meta.env.DEV && new URLSearchParams(location.search).has('design');

createRoot(document.getElementById('root')!).render(
  <StrictMode>{design ? <DesignPreview /> : <App />}</StrictMode>,
);
