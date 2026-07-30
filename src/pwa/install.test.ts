// Static checks on install metadata.
//
// A manifest is only ever exercised by installing the app on a real phone, so
// nothing here fails until someone tries — and then it fails as "the icon is a
// screenshot of the page" rather than as an error. These assertions are the
// cheap half: that every file the metadata names exists, is the size it claims,
// and that the pieces which make an install work are actually present.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APPLE_TOUCH_ICON, ICONS, manifest, REGISTER_TYPE } from './manifest';

const root = resolve(__dirname, '../..');
const publicFile = (name: string) => resolve(root, 'public', name);
const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');

/** Width and height straight out of the PNG header. */
function pngSize(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  expect(buf.subarray(1, 4).toString('ascii'), `${path} is not a PNG`).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('the manifest', () => {
  it('carries what an install needs', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.start_url).toBeTruthy();
    expect(manifest.scope).toBeTruthy();
    // A stable identity, so a moved install is the same app and not a second one.
    expect(manifest.id).toBeTruthy();
    expect(manifest.display).toBe('standalone');
  });

  it('states the colours the shell is painted with', () => {
    // Android draws the splash screen from these before any of our CSS runs, so
    // a mismatch here is a flash of the wrong colour on every cold start.
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(indexHtml).toContain(`content="${manifest.theme_color}"`);
  });

  it('offers both icon sizes an installer looks for', () => {
    const sizes = ICONS.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
  });

  it('marks one icon maskable, so Android does not letterbox it', () => {
    expect(ICONS.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('names only icons that exist, at the size claimed', () => {
    for (const icon of ICONS) {
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(publicFile(icon.src)), `${icon.src}`).toEqual({ width: w, height: h });
    }
  });
});

describe('the iOS home screen', () => {
  it('has a touch icon, since iOS ignores the manifest', () => {
    const { width, height } = pngSize(publicFile(APPLE_TOUCH_ICON.src));
    expect({ width, height }).toEqual({
      width: APPLE_TOUCH_ICON.size,
      height: APPLE_TOUCH_ICON.size,
    });
  });

  it('is opaque, because iOS composites transparency onto its own background', () => {
    const buf = readFileSync(publicFile(APPLE_TOUCH_ICON.src));
    // Colour type lives in the IHDR: 6 and 4 carry alpha, 2 and 0 do not.
    const colourType = buf.readUInt8(25);
    expect([4, 6]).not.toContain(colourType);
  });

  it('is linked from the document', () => {
    expect(indexHtml).toContain(`rel="apple-touch-icon"`);
    expect(indexHtml).toContain(APPLE_TOUCH_ICON.src);
  });

  it('declares the standalone shell', () => {
    expect(indexHtml).toContain('apple-mobile-web-app-capable');
    expect(indexHtml).toContain('apple-mobile-web-app-title');
    // viewport-fit=cover, or the notch crops the score in landscape.
    expect(indexHtml).toContain('viewport-fit=cover');
  });
});

describe('the service worker', () => {
  it('is registered to prompt, never to update itself', () => {
    // autoUpdate reloads the page the moment a new worker is ready, which
    // mid-practice throws away the take. See update.ts.
    expect(REGISTER_TYPE).toBe('prompt');
  });

  it('is wired to the config that builds it', () => {
    const config = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
    expect(config).toContain('registerType: REGISTER_TYPE');
    // Registration is ours, so the update can be held as an offer.
    expect(config).toContain('injectRegister: null');
    // The waiting worker must wait.
    expect(config).toContain('skipWaiting: false');
  });

  it('precaches the touch icon along with the runtime assets', () => {
    const config = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
    expect(config).toContain('APPLE_TOUCH_ICON.src');
  });
});
