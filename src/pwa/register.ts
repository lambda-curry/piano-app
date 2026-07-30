// The boundary between the app and the browser's service-worker machinery.
//
// Deliberately the only file that touches `navigator.serviceWorker`, and
// deliberately almost empty: everything worth testing lives in update.ts, which
// knows nothing about service workers. This part needs a real registration to
// exercise, so there is as little of it as possible.
//
// Registered by hand rather than through the plugin's virtual module, which
// pulls in workbox-window — a dependency for something the platform already
// does, and the generated worker already listens for the one message we send.

import { updateAvailable } from './update';

/**
 * Hand a waiting worker to the update store, as an offer.
 *
 * Applying it is two steps: tell the worker to stop waiting, then reload once it
 * has actually taken control. Reloading any earlier serves the old bundle again
 * — which is the trap that had a fix looking like it had not worked.
 */
let reloading = false;

function offer(worker: ServiceWorker): void {
  updateAvailable(
    () =>
      new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            // clientsClaim means a newly activated worker claims every open tab,
            // so this can arrive more than once and from a tab that did not ask.
            // Reload exactly once.
            if (reloading) return resolve();
            reloading = true;
            location.reload();
            resolve();
          },
          { once: true },
        );
        worker.postMessage({ type: 'SKIP_WAITING' });
      }),
  );
}

/**
 * Register the service worker and route any waiting update into the store.
 *
 * Dev has no service worker, and registering one there would serve a cached
 * bundle over the dev server's own — so this is a no-op outside a build.
 */
export async function registerServiceWorker(): Promise<void> {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

    // A worker that finished installing on an earlier visit and is still
    // waiting. Without this it would sit unnoticed until the next update.
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;

      installing.addEventListener('statechange', () => {
        // No controller means this is the first install, not an update — there
        // is nothing to interrupt and nothing to offer.
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          offer(installing);
        }
      });
    });
  } catch {
    // An unsupported or blocked service worker is not a reason to fail to start:
    // the app works without one, it just won't be available offline.
  }
}
