import type { LinkPreview, LinkPreviews } from './models/link-preview.model.js';

/** Which links are cards, for the editor as for the read view. */
export { type CardSite, linkAlone, mayPreview, siteOnCard } from './link-alone.js';

/** At most this many are asked at once: a page may hold many. */
export const ASKED_AT_ONCE = 4;
/** How long after a call that failed the same address may be asked again, in milliseconds. */
export const RETRY_AFTER = 60_000;

/** Told what a page says of itself; null where there is nothing to show, or it could not be asked. */
export type PreviewListener = (preview: LinkPreview | null) => void;

interface Entry {
  /** The answer: undefined until there is one. */
  preview: LinkPreview | null | undefined;
  /** When it failed last. */
  failedAt: number;
  waiting: Set<PreviewListener>;
  controller: AbortController | null;
}

interface Asker {
  entries: Map<string, Entry>;
  queue: string[];
  calls: number;
}

// By what asks: every editor and every read view on the page with the same one asks about an address once.
const askers = new WeakMap<LinkPreviews, Asker>();

function askerOf(ask: LinkPreviews): Asker {
  let asker = askers.get(ask);
  if (!asker) {
    asker = { entries: new Map(), queue: [], calls: 0 };
    askers.set(ask, asker);
  }

  return asker;
}

// Marks that turn the direction of the words after them: a page's words could read as others with one.
const TURNS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const line = (value: unknown, most: number): string | null => {
  const text = typeof value === 'string' ? value.replace(TURNS, '').replace(/\s+/g, ' ').trim() : '';

  return text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text || null;
};

/** A page's own words, or a host's: read as anything they may be. A card needs a title. */
function previewIn(answer: unknown): LinkPreview | null {
  if (typeof answer !== 'object' || answer === null) {
    return null;
  }
  const { title, description, siteName, picture } = answer as Record<string, unknown>;
  const name = line(title, 200);
  let source: string | null = null;
  try {
    source = typeof picture === 'string' && /^https?:$/.test(new URL(picture).protocol) ? picture : null;
  } catch {
    // Nothing a picture can be loaded from.
  }

  return name === null
    ? null
    : { title: name, description: line(description, 300), siteName: line(siteName, 80), picture: source };
}

function next(ask: LinkPreviews, asker: Asker): void {
  while (asker.calls < ASKED_AT_ONCE && asker.queue.length > 0) {
    const url = asker.queue.shift() as string;
    const entry = asker.entries.get(url);
    if (!entry || entry.waiting.size === 0 || entry.controller) {
      continue;
    }
    const controller = new AbortController();
    entry.controller = controller;
    asker.calls += 1;
    const settle = (preview: LinkPreview | null | undefined) => {
      asker.calls -= 1;
      if (entry.controller === controller) {
        entry.controller = null;
      }
      if (!controller.signal.aborted) {
        entry.preview = preview;
        entry.failedAt = preview === undefined ? Date.now() : entry.failedAt;
        const waiting = [...entry.waiting];
        entry.waiting.clear();
        waiting.forEach((listener) => listener(preview ?? null));
      }
      next(ask, asker);
    };
    Promise.resolve()
      .then(() => ask(url, { signal: controller.signal }))
      .then(
        (answer) => settle(previewIn(answer)),
        () => settle(undefined),
      );
  }
}

/** What is known of the page at an address: undefined where nobody asked, or nobody answered. */
export const knownPreview = (ask: LinkPreviews, url: string): LinkPreview | null | undefined =>
  askers.get(ask)?.entries.get(url)?.preview;

/**
 * Waits for what the page at an address says of itself, and tells `listener`
 * once. An address is asked about once for the whole page, a few at a time,
 * and one whose call failed again only a minute later: until then the
 * listener hears null at once. What is known already is told at once too.
 * The function returned stops waiting: a call nobody waits for is aborted.
 */
export function awaitPreview(ask: LinkPreviews, url: string, listener: PreviewListener): () => void {
  const asker = askerOf(ask);
  let entry = asker.entries.get(url);
  if (!entry) {
    entry = { preview: undefined, failedAt: -Infinity, waiting: new Set(), controller: null };
    asker.entries.set(url, entry);
  }
  if (entry.preview !== undefined || Date.now() - entry.failedAt < RETRY_AFTER) {
    listener(entry.preview ?? null);

    return () => undefined;
  }
  const { waiting } = entry;
  const told: PreviewListener = (preview) => listener(preview);
  waiting.add(told);
  asker.queue.push(url);
  next(ask, asker);

  return () => {
    if (waiting.delete(told) && waiting.size === 0) {
      entry.controller?.abort();
      entry.controller = null;
    }
  };
}
