// Serves the playground's uploads, which the page keeps in Cache Storage (src/uploads.ts): a static site
// has no server to upload to, and the editor stores only http(s) and same-origin addresses.
const CACHE = 'playground-uploads';
const scope = new URL(self.registration.scope);
const uploads = `${scope.pathname}uploads/`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
// A page opened past the worker (a reload that bypassed it) asks to be taken over.
self.addEventListener('message', (event) => {
  if (event.data === 'claim') {
    event.waitUntil(self.clients.claim());
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && url.origin === scope.origin && url.pathname.startsWith(uploads)) {
    event.respondWith(serve(event.request));
  }
});

async function serve(request) {
  const kept = await (await caches.open(CACHE)).match(request.url);
  if (!kept) {
    return new Response('This upload is no longer kept in this browser.', { status: 404 });
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  if (!range || (range[1] === '' && range[2] === '')) {
    return kept;
  }

  // Safari plays audio and video only from ranges.
  const body = await kept.blob();
  const size = body.size;
  const start = range[1] === '' ? Math.max(size - Number(range[2]), 0) : Number(range[1]);
  const end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Type': kept.headers.get('Content-Type') ?? 'application/octet-stream',
    },
  });
}
