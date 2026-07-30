import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { recordPlugin } from './vite-record-plugin';
import { manifest, APPLE_TOUCH_ICON, REGISTER_TYPE } from './src/pwa/manifest';
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

// getUserMedia needs a secure context, so testing on a real phone requires real
// HTTPS — plain http://<lan-ip> silently denies the mic. `pnpm cert` writes a
// Tailscale-issued cert here, which trusted devices already accept.
const KEY = '.certs/key.pem';
const CRT = '.certs/cert.pem';
// PREVIEW_HTTP skips the local cert: behind a tunnel, TLS is terminated at the
// edge and a self-signed origin would only have to be excepted again.
const haveCert = existsSync(KEY) && existsSync(CRT) && !process.env.PREVIEW_HTTP;

/**
 * Hostname a phone on the same network can reach this dev server by.
 *
 * getUserMedia needs a secure context, so testing on a real device means real
 * HTTPS on a real name — a Tailscale or ngrok host, say. Set PIANO_DEV_HOST to
 * yours; without it the dev server still runs, just over plain HTTP on
 * localhost, which is enough for everything except the microphone.
 */
const DEV_HOST = process.env.PIANO_DEV_HOST ?? '';

/**
 * Which build is running, stamped into every session recording.
 *
 * The service worker updates on the reload *after* a deploy, so a phone can be
 * running the previous bundle while the server serves the new one. That cost a
 * whole debugging round: a recording was analysed as evidence the fix hadn't
 * worked when in fact the fix had never been loaded. A recording that names its
 * own build makes that unmistakable instead of a guess.
 */
const BUILD_ID = (() => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'nogit';
  }
})();

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [
    react(),
    tailwindcss(),
    recordPlugin(),
    VitePWA({
      // Prompt, not autoUpdate: a waiting worker must never reload the page on
      // its own. src/pwa/update.ts explains what that cost mid-practice.
      registerType: REGISTER_TYPE,
      // Registered by src/pwa/register.ts instead, so the update becomes an
      // offer rather than something that happens to the player.
      injectRegister: null,
      includeAssets: ['model/*', 'wasm/*', 'capture-worklet.js', APPLE_TOUCH_ICON.src],
      manifest,
      workbox: {
        // The model and wasm runtime are ~2MB combined and must be cached for
        // offline practice; the default 2MiB cap would silently skip them.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,wasm,bin,json,png,svg}'],
        // Take over from a previous autoUpdate worker on the next load rather
        // than leaving an old one in charge indefinitely.
        clientsClaim: true,
        // Never skip waiting: that is the reload this whole change exists to
        // prevent. The waiting worker activates only when the player asks.
        skipWaiting: false,
      },
    }),
  ],
  server: {
    host: true,
    port: 5273,
    https: haveCert ? { key: readFileSync(KEY), cert: readFileSync(CRT) } : undefined,
    // Without this HMR dials localhost, which is meaningless from a phone.
    // The host comes from the environment because it is specific to whoever is
    // developing — testing on a real device needs a name that device can reach.
    hmr: haveCert && DEV_HOST ? { protocol: 'wss', host: DEV_HOST, port: 5273 } : undefined,
  },
  // The production preview is what gets shared, and it sits behind a tunnel that
  // terminates TLS at the edge — so it serves plain HTTP locally rather than
  // inheriting the dev server's self-signed cert, which the tunnel would have to
  // be told to ignore.
  preview: {
    port: 5274,
    host: true,
    https: undefined,
    // Set on every response, including assets, and independent of whether a
    // crawler parses the HTML. This is shared from a subdomain of a working
    // business's domain and is meant for people given the link, not for search.
    headers: { 'X-Robots-Tag': 'noindex, nofollow' },
    // Vite rejects requests whose Host header it doesn't recognise, which is a
    // sensible default for a dev machine and exactly wrong for a tunnel: the
    // hostname is assigned by Cloudflare and arrives as whatever the visitor
    // used. This build is deliberately public, so accept any host.
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        spike: resolve(__dirname, 'spike.html'),
      },
    },
  },
});
