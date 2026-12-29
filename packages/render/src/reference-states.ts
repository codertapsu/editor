import { type ReferenceKind, safeMediaSrc } from '@codertapsu/editor-core';

import type { ReferencePicture } from './models/reference-picture.model.js';
import type { ReferenceState } from './models/reference-state.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';

/**
 * What a host's providers said of the chips on the page, asked for once for
 * all of them: the editor's (editor-react) and the read view's
 * (enhanceRichContent) alike, so that a page with both asks once and shows
 * one answer.
 */

/** At most this many ids in one resolve call. */
export const RESOLVE_CHUNK = 100;

/**
 * How long an answer holds, in milliseconds. One this old is stale: a chip
 * still draws it, and its next need asks for it again (awaitReference), so a
 * page left open for hours catches up with a task done or access granted
 * since.
 */
export const STALE_AFTER = 60_000;

/** Told what resolve said about an id, or null when its call failed or left it out. */
export type ReferenceListener = (state: ReferenceState | null) => void;

/** One resolve call on its way: the ids it asks about, and how to abort it. */
interface Call {
  ids: readonly string[];
  controller: AbortController;
}

/** One kind of one provider: the chips waiting for an answer, the ids still to ask, the calls out. */
interface KindQueue {
  waiting: Map<string, Set<ReferenceListener>>;
  queued: Set<string>;
  calls: Map<string, Call>;
  flushing: boolean;
}

/** What resolve said about an id, and when it said it: null for an id its answer left out. */
interface Answer {
  state: ReferenceState | null;
  at: number;
}

/**
 * One provider's answers, by `kind:id`, and each of its kinds' queue. An id
 * an answer left out keeps its stored label, and is asked about again once
 * that answer is stale, as any other: access may have been granted since.
 */
interface Answers {
  known: Map<string, Answer>;
  queues: Map<ReferenceKind, KindQueue>;
}

// By provider object: every editor on the page with the same provider shares
// its answers, and a provider the host lets go of takes them with it.
const answers = new WeakMap<ReferenceStates, Answers>();

function answersOf(provider: ReferenceStates): Answers {
  let entry = answers.get(provider);
  if (!entry) {
    entry = { known: new Map(), queues: new Map() };
    answers.set(provider, entry);
  }

  return entry;
}

/**
 * The answer about `key`, where resolve gave it less than STALE_AFTER ago.
 * Either way: a clock set back keeps no answer fresh for longer.
 */
function freshAnswer(entry: Answers | undefined, key: string): Answer | undefined {
  const answer = entry?.known.get(key);

  return answer && Math.abs(Date.now() - answer.at) < STALE_AFTER ? answer : undefined;
}

function queueOf(entry: Answers, kind: ReferenceKind): KindQueue {
  let queue = entry.queues.get(kind);
  if (!queue) {
    queue = { waiting: new Map(), queued: new Set(), calls: new Map(), flushing: false };
    entry.queues.set(kind, queue);
  }

  return queue;
}

const isLength = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** A picture an `<img>` may load, its size known: else none. */
function pictureIn(value: unknown): ReferencePicture | null {
  const { src, width, height } = (value ?? {}) as Record<string, unknown>;
  const address = safeMediaSrc(src);

  return address && isLength(width) && isLength(height) ? { src: address, width, height } : null;
}

/**
 * One id's answer, read defensively: the host's, so it may be anything. A
 * state needs a boolean `access`; a label, a status and a picture count only
 * with access, so a reader without it never sees a title. An id the answer leaves
 * out (or holds as something else) has no state, as a failed call has none.
 */
function stateIn(answer: unknown, id: string): ReferenceState | null {
  if (typeof answer !== 'object' || answer === null || !Object.prototype.hasOwnProperty.call(answer, id)) {
    return null;
  }
  const value: unknown = (answer as Record<string, unknown>)[id];
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { access, label, status, own, picture } = value as Record<string, unknown>;
  if (typeof access !== 'boolean') {
    return null;
  }
  if (!access) {
    return { access: false };
  }
  const state: ReferenceState = { access: true };
  if (typeof label === 'string' && label.trim()) {
    state.label = label.trim();
  }
  if (status === 'open' || status === 'done' || status === 'closed') {
    state.status = status;
  }
  if (own === true) {
    state.own = true;
  }
  const seen = pictureIn(picture);
  if (seen) {
    state.picture = seen;
  }

  return state;
}

/** Asks `provider` about `ids` in one call, and tells whoever still waits for each. */
function ask(provider: ReferenceStates, kind: ReferenceKind, entry: Answers, queue: KindQueue, ids: string[]): void {
  const controller = new AbortController();
  const call: Call = { ids, controller };
  for (const id of ids) {
    queue.calls.set(id, call);
  }
  const settle = (answer: unknown) => {
    for (const id of ids) {
      if (queue.calls.get(id) === call) {
        queue.calls.delete(id);
      }
    }
    // Aborted: nobody waits for any of its ids any more.
    if (controller.signal.aborted) {
      return;
    }
    // An answer, not a failed call: an id it leaves out is known to have no
    // state, as a failed call's ids are not. A failed call leaves what was
    // known as it was, stale: still drawn, and asked for again at the next need.
    const answered = typeof answer === 'object' && answer !== null;
    const at = Date.now();
    for (const id of ids) {
      const state = stateIn(answer, id);
      if (state || answered) {
        entry.known.set(`${kind}:${id}`, { state, at });
      }
      const listeners = queue.waiting.get(id);
      queue.waiting.delete(id);
      listeners?.forEach((listener) => listener(state));
    }
  };
  let answer: Promise<unknown>;
  try {
    answer = Promise.resolve(provider.resolve?.call(provider, ids, { signal: controller.signal }));
  } catch (error) {
    answer = Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
  answer.then(settle, () => settle(null));
}

/**
 * Asks about every id queued since the last call, once the moment that
 * queued them is over: a document's chips are all drawn in one go, and all
 * told of a need in one go, so opening it, or coming back to it, costs one
 * call per kind it holds (more only past 100 ids).
 */
function flush(provider: ReferenceStates, kind: ReferenceKind, entry: Answers, queue: KindQueue): void {
  queue.flushing = false;
  const ids = [...queue.queued].filter(
    (id) => queue.waiting.has(id) && !queue.calls.has(id) && !freshAnswer(entry, `${kind}:${id}`),
  );
  queue.queued.clear();
  for (let start = 0; start < ids.length; start += RESOLVE_CHUNK) {
    ask(provider, kind, entry, queue, ids.slice(start, start + RESOLVE_CHUNK));
  }
}

/**
 * What `provider`'s resolve said last about this chip's target, stale or
 * not: a chip draws it until a newer answer comes, and keeps it where the
 * call for one fails. Null for an id the answer left out, which keeps its
 * stored label; undefined for one no answer has told of yet.
 */
export function knownReference(
  provider: ReferenceStates,
  kind: ReferenceKind,
  id: string,
): ReferenceState | null | undefined {
  return answers.get(provider)?.known.get(`${kind}:${id}`)?.state;
}

/**
 * What `provider`'s resolve said about this chip's target less than a
 * minute ago, as knownReference gives it, and undefined where it said
 * nothing since: for what goes into the document, which a stale answer
 * should not decide (a pasted link made its chip, titled as it says).
 */
export function freshReference(
  provider: ReferenceStates,
  kind: ReferenceKind,
  id: string,
): ReferenceState | null | undefined {
  return freshAnswer(answers.get(provider), `${kind}:${id}`)?.state;
}

/** When `provider` said that (knownReference), as Date.now tells it; before all time where it said nothing, or is doubted. */
export function answeredAt(provider: ReferenceStates, kind: ReferenceKind, id: string): number {
  return answers.get(provider)?.known.get(`${kind}:${id}`)?.at ?? -Infinity;
}

/**
 * What `provider` said about a target as it changed it (setDone), newer than
 * anything its resolve said: read as an answer of resolve's is, over what was
 * known. Nothing it can read leaves that as it was, with `status`.
 */
export function rememberReference(
  provider: ReferenceStates,
  kind: ReferenceKind,
  id: string,
  answer: unknown,
  status: ReferenceState['status'],
): void {
  const known = knownReference(provider, kind, id);
  const state = { access: true, ...known, status, ...stateIn({ [id]: answer }, id) };
  answersOf(provider).known.set(`${kind}:${id}`, { state, at: Date.now() });
}

/** What `provider` said about a target may no longer hold: still drawn, and asked for again at its chip's next need. */
export function doubtReference(provider: ReferenceStates, kind: ReferenceKind, id: string): void {
  const answer = answers.get(provider)?.known.get(`${kind}:${id}`);
  if (answer) {
    answer.at = -Infinity;
  }
}

/**
 * Waits for what `provider`'s resolve says about a chip's target, and tells
 * `listener` once, with the state or with null (the call failed, or left the
 * id out). Nothing is asked for an id answered less than a minute ago
 * (STALE_AFTER), one left out included, nor by a provider without resolve.
 * An older answer is asked for again, and knownReference still gives it
 * until the new one comes, and after a call that fails.
 *
 * Every id asked at the same moment, by any editor on the page, goes in one
 * call per kind, at most 100 ids each; an id already on its way waits for
 * that call. The function returned stops waiting: a call nobody waits for
 * any more is aborted (its signal), and what it might still answer is
 * dropped. A failed call is never repeated here: the chip asks again on its
 * next need, and only then.
 */
export function awaitReference(
  provider: ReferenceStates,
  kind: ReferenceKind,
  id: string,
  listener: ReferenceListener,
): () => void {
  if (typeof provider.resolve !== 'function' || freshAnswer(answers.get(provider), `${kind}:${id}`)) {
    return () => undefined;
  }
  const entry = answersOf(provider);
  const queue = queueOf(entry, kind);
  let listeners = queue.waiting.get(id);
  if (!listeners) {
    listeners = new Set();
    queue.waiting.set(id, listeners);
  }
  listeners.add(listener);
  if (!queue.calls.has(id) && !queue.queued.has(id)) {
    queue.queued.add(id);
    if (!queue.flushing) {
      queue.flushing = true;
      queueMicrotask(() => flush(provider, kind, entry, queue));
    }
  }

  return () => {
    const current = queue.waiting.get(id);
    if (!current?.delete(listener) || current.size > 0) {
      return;
    }
    queue.waiting.delete(id);
    queue.queued.delete(id);
    const call = queue.calls.get(id);
    if (call && call.ids.every((each) => !queue.waiting.has(each))) {
      call.controller.abort();
      for (const each of call.ids) {
        if (queue.calls.get(each) === call) {
          queue.calls.delete(each);
        }
      }
    }
  };
}
