import type { PlaceStorage } from './models/place-storage.model.js';

/*
 * A video or a sound file goes on where it was stopped: its place is kept
 * on this device, in the storage the host lends, and given back as it loads
 * again. One list for all of them, newest first. The addresses are not in
 * it, only a number made of each: an address may hold a signature. Every
 * read and write may fail (a private window, a full storage): the player
 * then starts at the beginning, as without one.
 */

/** A player's number, its place in whole seconds, and when it was kept. */
type Kept = [player: number, place: number, at: number];

const KEY = 'zre.places';

/** Places kept at most, and for how long: past that, nobody goes on with it. */
const MOST = 50;
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

/** What lasts less, in seconds, always starts at the beginning. */
const SHORTEST = 30;

/** In seconds: how often a place is kept while it plays, and what is too close to the beginning, or the end, to be one. */
const STEP = 5;

/** The share at the end that counts as seen: a long video's last words, or its credits. */
const TAIL = 0.05;

/** The players' places still good; none where the storage gives none. */
function places(storage: PlaceStorage): Kept[] {
  try {
    const stored: unknown = JSON.parse(storage.getItem(KEY) || '[]');
    const good = (one: unknown): one is Kept =>
      Array.isArray(one) &&
      one.length === 3 &&
      one.every((part) => Number.isFinite(part)) &&
      Date.now() - (one as Kept)[2] < KEPT_MS;

    return Array.isArray(stored) ? stored.filter(good) : [];
  } catch {
    return [];
  }
}

/** Keeps a player's place, before the others'; 0 for none. */
function write(storage: PlaceStorage, player: number, place: number): void {
  const others = places(storage).filter(([other]) => other !== player);
  const own: Kept[] = place ? [[player, place, Date.now()]] : [];
  try {
    storage.setItem(KEY, JSON.stringify([...own, ...others].slice(0, MOST)));
  } catch {
    // Not kept: it starts at the beginning next time.
  }
}

/** A number made of an address (FNV-1a): the same address, the same number. */
function numberOf(address: string): number {
  let number = 0x811c9dc5;
  for (let at = 0; at < address.length; at += 1) {
    number = Math.imul(number ^ address.charCodeAt(at), 0x01000193);
  }

  return number >>> 0;
}

/**
 * Has a video or a sound file go on where it was stopped, on this device:
 * its place is kept in `storage` as it plays, and it goes there as it loads
 * again, its controls showing so. One played to its end starts over, and so
 * does one shorter than half a minute. `wanted` says no for one that is not
 * followed from its beginning to its end, one that plays over and over say;
 * it is asked each time. Gives back what stops it.
 */
export function keepPlace(player: HTMLMediaElement, storage: PlaceStorage, wanted = (): boolean => true): () => void {
  let kept = 0;

  /** Whether it has a place at all: not while it is loading. */
  const long = (): boolean => player.readyState > 0 && player.duration >= SHORTEST && wanted();

  /** The time as a place: 0 close to the beginning or to the end, and in one whose end is not known. */
  const placeOf = (time: number): number =>
    time >= STEP && time < player.duration - Math.max(STEP, player.duration * TAIL) ? Math.floor(time) : 0;

  const goOn = (): void => {
    const number = numberOf(player.src);
    kept = long() ? placeOf(places(storage).find(([other]) => other === number)?.[1] ?? 0) : 0;
    if (kept) {
      player.currentTime = kept;
    }
  };
  const keep = (): void => {
    const place = long() ? placeOf(player.currentTime) : kept;
    if (place !== kept) {
      kept = place;
      write(storage, numberOf(player.src), place);
    }
  };
  const onTime = (): void => {
    if (Math.abs(player.currentTime - kept) >= STEP) {
      keep();
    }
  };

  player.addEventListener('loadedmetadata', goOn);
  player.addEventListener('timeupdate', onTime);
  player.addEventListener('pause', keep);
  // Loaded before this came, and at its beginning still.
  if (player.readyState > 0 && player.currentTime < STEP) {
    goOn();
  }

  return () => {
    keep();
    player.removeEventListener('loadedmetadata', goOn);
    player.removeEventListener('timeupdate', onTime);
    player.removeEventListener('pause', keep);
  };
}
