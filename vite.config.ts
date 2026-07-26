import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { recordPlugin } from './vite-record-plugin';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

// getUserMedia needs a secure context, so testing on a real phone requires real
// HTTPS — plain http://<lan-ip> silently denies the mic. `pnpm cert` writes a
// Tailscale-issued cert here, which trusted devices already accept.
const KEY = '.certs/key.pem';
const CRT = '.certs/cert.pem';
const haveCert = existsSync(KEY) && existsSync(CRT);

export default defineConfig({
  plugins: [
    react(),
    recordPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['model/*', 'wasm/*', 'capture-worklet.js'],
      manifest: {
        name: 'Piano',
        short_name: 'Piano',
        description: 'Learn to read sheet music and play along',
        theme_color: '#0e1116',
        background_color: '#0e1116',
        display: 'standalone',
        // Landscape is the better reading posture — more measures per line means
        // fewer breaks — but the library and progress screens read fine upright,
        // so don't lock her out of either.
        orientation: 'any',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The model and wasm runtime are ~2MB combined and must be cached for
        // offline practice; the default 2MiB cap would silently skip them.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,wasm,bin,json,png,svg}'],
      },
    }),
  ],
  server: {
    host: true,
    port: 5273,
    https: haveCert ? { key: readFileSync(KEY), cert: readFileSync(CRT) } : undefined,
    // Without this HMR dials localhost, which is meaningless from a phone.
    hmr: haveCert ? { protocol: 'wss', host: 'minip3.tail769eb9.ts.net', port: 5273 } : undefined,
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
