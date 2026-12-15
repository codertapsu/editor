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

/** Keeps `file` and resolves to the address the document stores for it. */
export async function storeUpload(file: File): Promise<string> {
  await serveUploads();
  const address = `${BASE}uploads/${crypto.randomUUID()}/${encodeURIComponent(file.name)}`;
  const headers = { 'Content-Type': file.type || 'application/octet-stream', 'Content-Length': String(file.size) };
  await (await caches.open(CACHE)).put(address, new Response(file, { headers }));
  // As if over a network, so the editor's "Uploading…" notice shows.
  await new Promise((resolve) => setTimeout(resolve, 400));
  return address;
}

/** Drops every kept upload (Start over). */
export async function forgetUploads(): Promise<void> {
  await caches.delete(CACHE);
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
