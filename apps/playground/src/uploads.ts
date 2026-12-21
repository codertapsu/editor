import type { UploadOptions } from '@codertapsu/editor-react';

/**
 * Uploads for a site without a server: each file is kept in this browser's Cache Storage, under an
 * address of the site's own (`<base>uploads/<id>/<name>`), which the service worker in public/sw.js
 * serves. The editor stores only http(s) and same-origin addresses, never a `blob:` preview, so this is
 * what lets a picture outlive the page: in the stored value, the read view and after a reload.
 */
const CACHE = 'playground-uploads';
const BASE = import.meta.env.BASE_URL;

let serving: Promise<void> | null = null;

/** Resolves once the service worker controls this page, so that it serves the uploads the page shows. */
function serveUploads(): Promise<void> {
  serving ??= (async () => {
    const workers = navigator.serviceWorker;
    if (!workers) {
      throw new Error('This browser has no service workers here, so uploads cannot be kept.');
    }
    await workers.register(`${BASE}sw.js`, { scope: BASE });
    const registration = await workers.ready;
    if (!workers.controller) {
      // A page opened before the worker was (or reloaded past it) is taken over now.
      const controlled = new Promise<void>((resolve) =>
        workers.addEventListener('controllerchange', () => resolve(), { once: true }),
      );
      registration.active?.postMessage('claim');
      await withTimeout(controlled, 5000);
    }
  })();
  // A failure is not kept: the next upload tries again.
  serving.catch(() => {
    serving = null;
  });
  return serving;
}

// As if over a network: how many times an upload says how far it has got, and how long each step
// takes. About a second and a half in all, long enough to see a card's bar fill, and to press Cancel.
const STEPS = 10;
const STEP_MS = 150;

// The files with "fail" in their name that failed once: sent again (Retry), each one goes.
const failedOnce = new WeakSet<File>();

/**
 * Keeps `file` and resolves to the address the document stores for it. As if over a network, it says
 * how far it has got (`onProgress`) in STEPS steps over about 1.5 s, and keeps the file only at the
 * end. Aborted through `signal` (Cancel), it stops at once and keeps nothing, rejecting as the signal
 * says. A file whose name contains "fail" fails on purpose, halfway, the first time it is sent, so
 * that the editor's Retry can be tried: sent again, it goes.
 */
export async function storeUpload(
  file: File,
  { signal, onProgress }: Pick<UploadOptions, 'signal' | 'onProgress'>,
): Promise<string> {
  await serveUploads();
  for (let step = 1; step <= STEPS; step++) {
    await wait(STEP_MS, signal);
    if (step === STEPS / 2 && file.name.toLowerCase().includes('fail') && !failedOnce.has(file)) {
      failedOnce.add(file);
      throw new Error(`${file.name} failed on purpose, as its name asks. Retry sends it.`);
    }
    onProgress(step / STEPS);
  }
  signal.throwIfAborted();
  const address = `${BASE}uploads/${crypto.randomUUID()}/${encodeURIComponent(file.name)}`;
  const headers = { 'Content-Type': file.type || 'application/octet-stream', 'Content-Length': String(file.size) };
  await (await caches.open(CACHE)).put(address, new Response(file, { headers }));
  return address;
}

/** Drops every kept upload (Start over). */
export async function forgetUploads(): Promise<void> {
  await caches.delete(CACHE);
}

/** Resolves after `ms`; rejects at once once `signal` is aborted, with its reason (an AbortError). */
function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    if (signal.aborted) {
      abort();
    } else {
      signal.addEventListener('abort', abort, { once: true });
    }
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The upload service did not start.')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
