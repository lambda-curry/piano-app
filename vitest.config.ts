import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';

/**
 * Two suites, because they answer different questions.
 *
 * `unit` runs in node and covers the pure core — scoring, matching, notation.
 * It's fast enough to run on every save.
 *
 * `browser` runs in real Chromium and covers what happy-dom structurally
 * cannot: whether the notation renderer actually drew the score, whether the
 * cursor tracks the matcher, whether controls fit on the screen they're read
 * from. Every bug in this app that reached a player lived in that gap.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['src/**/*.browser.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.browser.test.{ts,tsx}'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            // Landscape at the size the app is actually read at: propped on a
            // music desk. A default 1280×720 window would pass layout
            // assertions that a phone fails.
            instances: [{ browser: 'chromium', viewport: { width: 874, height: 402 } }],
          },
        },
      },
    ],
  },
});
