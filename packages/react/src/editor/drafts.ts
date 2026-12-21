import type { JSONContent } from '@tiptap/core';

import type { EditorStorage } from '../models/editor-storage.model.js';
import type { StoredDraft } from '../models/stored-draft.model.js';

/*
 * Drafts (RichEditorProps.draft): what someone typed and has not sent yet,
 * kept on this device through the storage the host lends, so a page that
 * reloads, or a WebView the system closed in the background, loses nothing.
 * Each draft is an entry of its own; an index beside them says when each
 * one expires, since a storage the host lends need not list its keys, and
 * the index is how old drafts are found and dropped. Every read and write
 * may fail (a private window, a full storage, a locked-down WebView): a
 * draft is then not kept, and the editor goes on as without one.
 */

const PREFIX = 'zre.draft.';
const INDEX = 'zre.drafts';
const VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Days an untouched draft is kept when the host says nothing else. */
export const DRAFT_TTL_DAYS = 7;

/**
 * The longest draft kept, in characters of its stored JSON (UTF-16 code
 * units, as a page's storage counts them): a small share of the few million
 * a page's storage holds.
 */
export const MAX_DRAFT_LENGTH = 256 * 1024;

/** Drafts kept at most; past that, the ones closest to expiring go first. */
export const MAX_DRAFTS = 50;

/** A lifetime in days the host gave, or the default: a positive number, a year at most. */
export function draftDays(ttlDays: number | undefined): number {
  return typeof ttlDays === 'number' && Number.isFinite(ttlDays) && ttlDays > 0
    ? Math.min(ttlDays, 365)
    : DRAFT_TTL_DAYS;
}

/** The draft kept under `key`, unless it expired by `now` (it is dropped then); null for none. */
export function readDraft(storage: EditorStorage, key: string, now: number): StoredDraft | null {
  let record: unknown;
  try {
    record = JSON.parse(storage.getItem(PREFIX + key) || 'null');
  } catch {
    return null;
  }
  if (!isRecord(record) || record['v'] !== VERSION) {
    return null;
  }
  const { at, until, doc } = record;
  if (typeof at !== 'number' || typeof until !== 'number' || !isDoc(doc)) {
    return null;
  }
  if (until <= now) {
    removeDraft(storage, key);

    return null;
  }

  return { at, doc };
}

/**
 * Keeps `doc` as the draft under `key`, for `ttlDays` from `now`; true when
 * it was kept. One too long to keep, or that the storage refuses, is not,
 * and the draft kept before it goes too: it would bring back older words.
 */
export function writeDraft(
  storage: EditorStorage,
  key: string,
  doc: JSONContent,
  { now, ttlDays }: { now: number; ttlDays: number },
): boolean {
  const until = now + ttlDays * DAY_MS;
  const text = JSON.stringify({ v: VERSION, at: now, until, doc });
  if (text.length > MAX_DRAFT_LENGTH) {
    removeDraft(storage, key);

    return false;
  }
  try {
    storage.setItem(PREFIX + key, text);
  } catch {
    removeDraft(storage, key);

    return false;
  }
  const index = readIndex(storage);
  index.set(key, until);
  writeIndex(storage, pruned(storage, index, now, key));

  return true;
}

/** Drops the draft kept under `key`, if any. */
export function removeDraft(storage: EditorStorage, key: string): void {
  drop(storage, key);
  const index = readIndex(storage);
  if (index.delete(key)) {
    writeIndex(storage, index);
  }
}

/**
 * Drops the draft kept under `key`, with no editor needed: for a host whose
 * editor is gone by the time what was typed is accepted (a composer that
 * closes on Send, a page left while the request was out). An editor still
 * open with that key would save a change it holds again: call its handle's
 * clearDraft() instead.
 */
export function discardDraft(storage: EditorStorage, key: string): void {
  removeDraft(storage, key);
}

/**
 * Drops every draft whose key starts with `keyPrefix` ('' for all of them):
 * for signing out on a shared device, with keys that start with the
 * person's id. They are found through the drafts' index, as the editor never
 * lists a storage's keys, so a draft whose index entry could not be written
 * (a full storage) is not found, and expires unseen.
 */
export function discardDrafts(storage: EditorStorage, { keyPrefix }: { keyPrefix: string }): void {
  const index = readIndex(storage);
  let found = false;
  for (const key of [...index.keys()]) {
    if (key.startsWith(keyPrefix)) {
      drop(storage, key);
      index.delete(key);
      found = true;
    }
  }
  if (found) {
    writeIndex(storage, index);
  }
}

/** Drops the drafts that expired by `now`, and the ones past MAX_DRAFTS closest to expiring. */
export function pruneDrafts(storage: EditorStorage, now: number): void {
  const index = readIndex(storage);
  const kept = pruned(storage, index, now);
  if (kept.size !== index.size) {
    writeIndex(storage, kept);
  }
}

/**
 * The index's entries that stay, the others' drafts dropped: `keep` (the
 * draft just written), then the rest that have not expired, latest to expire
 * first, up to MAX_DRAFTS in all.
 */
function pruned(storage: EditorStorage, index: Map<string, number>, now: number, keep?: string): Map<string, number> {
  const kept = new Map<string, number>();
  const keptUntil = keep === undefined ? undefined : index.get(keep);
  if (keep !== undefined && keptUntil !== undefined) {
    kept.set(keep, keptUntil);
  }
  const others = [...index].filter(([key]) => key !== keep).sort(([, a], [, b]) => b - a);
  for (const [key, until] of others) {
    if (until > now && kept.size < MAX_DRAFTS) {
      kept.set(key, until);
    } else {
      drop(storage, key);
    }
  }

  return kept;
}

/** Removes a draft's entry, leaving the index alone. */
function drop(storage: EditorStorage, key: string): void {
  try {
    if (storage.removeItem) {
      storage.removeItem(PREFIX + key);
    } else {
      storage.setItem(PREFIX + key, '');
    }
  } catch {
    // Off or refusing: nothing was kept there either.
  }
}

/** The index as a map, key to expiry (a map: a key may be any text, "__proto__" too). */
function readIndex(storage: EditorStorage): Map<string, number> {
  const index = new Map<string, number>();
  try {
    const stored: unknown = JSON.parse(storage.getItem(INDEX) || '{}');
    if (isRecord(stored)) {
      for (const [key, until] of Object.entries(stored)) {
        if (typeof until === 'number' && Number.isFinite(until)) {
          index.set(key, until);
        }
      }
    }
  } catch {
    // Unreadable: the drafts it listed expire unseen, as an emptied storage's would.
  }

  return index;
}

function writeIndex(storage: EditorStorage, index: Map<string, number>): void {
  try {
    storage.setItem(INDEX, JSON.stringify(Object.fromEntries(index)));
  } catch {
    // Off or full: the drafts stay; only their expiry is not written down.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDoc(value: unknown): value is JSONContent {
  return isRecord(value) && value['type'] === 'doc';
}
