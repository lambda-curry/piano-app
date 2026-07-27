// Theme selection.
//
// Themes are declared in tokens.css and selected by an attribute on <html>, so
// switching is one DOM write and never a re-render of anything. This module owns
// only which one is active and remembering it.

const KEY = 'piano-app.theme.v1';

export const THEMES = [
  {
    id: 'music-desk',
    name: 'Music Desk',
    description: 'Warm paper on dark wood. Built for a dim room.',
  },
  {
    id: 'daylight',
    name: 'Daylight',
    description: 'The same desk by a window, for practising in a bright room.',
  },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];

export const DEFAULT_THEME: ThemeId = 'music-desk';

const isTheme = (value: string | null): value is ThemeId =>
  THEMES.some((t) => t.id === value);

export function loadTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(KEY);
    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/**
 * Applies a theme and remembers it.
 *
 * The browser chrome is told about the change too: on a phone propped at eye
 * level the status bar sits directly above the app, and a mismatched strip
 * across the top is the most visible thing on the screen.
 */
export function applyTheme(theme: ThemeId): void {
  document.documentElement.dataset.theme = theme;

  const room = getComputedStyle(document.documentElement).getPropertyValue('--room').trim();
  if (room) {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', room);
  }

  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // A theme that doesn't persist is a small loss; failing here isn't.
  }
}
