// Install metadata, kept here rather than inline in vite.config.ts so it can be
// asserted against — a manifest is only ever exercised by installing the app on
// a real phone, which is exactly the kind of thing that rots unnoticed.
//
// See install.test.ts, which checks every file named here actually exists and is
// the size it claims.

/** Every icon the manifest declares, relative to the site root. */
export const ICONS = [
  { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
  { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
  // Maskable is a *separate* declaration of the same file: Android crops any
  // icon to its platform shape, and without one marked maskable it letterboxes
  // the whole square inside the shape.
  { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
];

/**
 * iOS ignores the manifest's icons entirely and reads this link tag instead.
 * Without it the home-screen icon is a screenshot of the page.
 *
 * Flattened onto the background colour, because iOS composites transparency
 * against a background of its own choosing.
 */
export const APPLE_TOUCH_ICON = { src: 'apple-touch-icon.png', size: 180 };

export const manifest = {
  // A stable identity independent of where it happens to be served, so a moved
  // or re-pathed install is recognised as the same app rather than a second one.
  id: '/',
  name: 'Piano',
  short_name: 'Piano',
  description: 'Learn to read sheet music and play along',
  theme_color: '#0e1116',
  background_color: '#0e1116',
  display: 'standalone' as const,
  // Landscape is the better reading posture — more measures per line means
  // fewer breaks — but the library and progress screens read fine upright, so
  // don't lock her out of either.
  orientation: 'any' as const,
  start_url: '/',
  // Everything the app serves. Without it the scope is inferred from start_url,
  // which is the same here, but stating it keeps a future subpath honest.
  scope: '/',
  lang: 'en',
  dir: 'ltr' as const,
  icons: ICONS,
};

/**
 * Prompt, never autoUpdate.
 *
 * autoUpdate activates a new worker and reloads the page as soon as one is
 * ready. During practice that is a reload in the middle of a take: the audio
 * graph, the matcher and the run's results are all in memory and all of it goes.
 * See src/pwa/update.ts for what replaced it.
 */
export const REGISTER_TYPE = 'prompt' as const;
