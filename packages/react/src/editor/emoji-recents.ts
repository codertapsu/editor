import type { EditorStorage } from '../models/editor-storage.model.js';

/** The emoji this user picked, most recent first. */
const KEY = 'zre.recent-emoji';

/** As many as the list ranks up; older picks drop off. */
const LIMIT = 24;

/*
 * Deliberately device-local state: it only ranks the ":" list, it is
 * rewritten on every pick, and it has no reason to follow the user to
 * another device. So it goes through the storage the host lends
 * (EditorHost.storage), never through the bare global.
 */

/**
 * The ids of the emoji picked last, most recent first, from the ":" list or
 * the sheet. Our own record: emoji-mart's counts its nine default emoji as
 * picks once anything is picked, and those would outrank what the user
 * types. None without a storage, or where it refuses (a private window, a
 * locked-down WebView).
 */
export function recentEmoji(storage: EditorStorage | null): string[] {
  if (!storage) {
    return [];
  }
  try {
    const stored: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');

    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string').slice(0, LIMIT) : [];
  } catch {
    return [];
  }
}

/** Puts a pick first. */
export function rememberEmoji(storage: EditorStorage | null, id: string): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(KEY, JSON.stringify([id, ...recentEmoji(storage).filter((other) => other !== id)].slice(0, LIMIT)));
  } catch {
    // Storage full or off: the emoji still went in, it only does not rank up.
  }
}
