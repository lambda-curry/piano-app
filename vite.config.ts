import { defineConfig } from 'vite';
import { readFileSync, existsSync } from 'node:fs';

// getUserMedia needs a secure context, so testing on a real phone requires real
// HTTPS — plain http://<lan-ip> silently denies the mic. `pnpm cert` writes a
// Tailscale-issued cert here, which her phone already trusts.
const KEY = '.certs/key.pem';
const CRT = '.certs/cert.pem';
const haveCert = existsSync(KEY) && existsSync(CRT);

export default defineConfig({
  server: {
    host: true,
    port: 5273,
    https: haveCert ? { key: readFileSync(KEY), cert: readFileSync(CRT) } : undefined,
    // Without this HMR dials localhost, which is meaningless from a phone.
    hmr: haveCert ? { protocol: 'wss', host: 'minip3.tail769eb9.ts.net', port: 5273 } : undefined,
  },
  build: { target: 'es2022' },
});
