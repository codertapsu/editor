import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

/** At most this many ids in one resolve call. */
export const RESOLVE_CHUNK = 100;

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

/**
 * One provider's answers, by `kind:id`, kept for the page's life, and each
 * of its kinds' queue. Null for an id an answer left out: it keeps its
 * stored label, and is not asked about again.
 */
interface Answers {
  known: Map<string, ReferenceState | null>;
  queues: Map<ReferenceKind, KindQueue>;
}

// By provider object: every editor on the page with the same provider shares
// its answers, and a provider the host lets go of takes them with it.
const answers = new WeakMap<ReferenceProvider, Answers>();

function answersOf(provider: ReferenceProvider): Answers {
  let entry = answers.get(provider);
  if (!entry) {
    entry = { known: new Map(), queues: new Map() };
    answers.set(provider, entry);
  }

  return entry;
}

function queueOf(entry: Answers, kind: ReferenceKind): KindQueue {
  let queue = entry.queues.get(kind);
  if (!queue) {
    queue = { waiting: new Map(), queued: new Set(), calls: new Map(), flushing: false };
    entry.queues.set(kind, queue);
  }

  return queue;
}

/**
 * One id's answer, read defensively: the host's, so it may be anything. A
 * state needs a boolean `access`; a label and a status count only with
 * access, so a reader without it never sees a title. An id the answer leaves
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
  const { access, label, status } = value as Record<string, unknown>;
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

  return state;
}

/** Asks `provider` about `ids` in one call, and tells whoever still waits for each. */
function ask(provider: ReferenceProvider, kind: ReferenceKind, entry: Answers, queue: KindQueue, ids: string[]): void {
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
    // state, as a failed call's ids are not.
    const answered = typeof answer === 'object' && answer !== null;
    for (const id of ids) {
      const state = stateIn(answer, id);
      if (state || answered) {
        entry.known.set(`${kind}:${id}`, state);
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
 * queued them is over: a document's chips are all drawn in one go, so
 * opening it costs one call per kind it holds (more only past 100 ids).
 */
function flush(provider: ReferenceProvider, kind: ReferenceKind, entry: Answers, queue: KindQueue): void {
  queue.flushing = false;
  const ids = [...queue.queued].filter(
    (id) => queue.waiting.has(id) && !queue.calls.has(id) && !entry.known.has(`${kind}:${id}`),
  );
  queue.queued.clear();
  for (let start = 0; start < ids.length; start += RESOLVE_CHUNK) {
    ask(provider, kind, entry, queue, ids.slice(start, start + RESOLVE_CHUNK));
  }
}

/**
 * What `provider`'s resolve said about this chip's target, once it said it:
 * for the page's life. Null for an id an answer left out, which keeps its
 * stored label; undefined for one no answer has told of yet.
 */
export function knownReference(
  provider: ReferenceProvider,
  kind: ReferenceKind,
  id: string,
): ReferenceState | null | undefined {
  return answers.get(provider)?.known.get(`${kind}:${id}`);
}

/**
 * Waits for what `provider`'s resolve says about a chip's target, and tells
 * `listener` once, with the state or with null (the call failed, or left the
 * id out: the chip keeps its stored label). Nothing is asked for an id
 * already answered (knownReference has it), nor one an answer left out,
 * which is not asked about again while the page is open, nor by a provider
 * without resolve.
 *
 * Every id asked at the same moment, by any editor on the page, goes in one
 * call per kind, at most 100 ids each; an id already on its way waits for
 * that call. The function returned stops waiting: a call nobody waits for
 * any more is aborted (its signal), and what it might still answer is
 * dropped. A failed call is never repeated here: the chip asks again on its
 * next need, and only then.
 */
export function awaitReference(
  provider: ReferenceProvider,
  kind: ReferenceKind,
  id: string,
  listener: ReferenceListener,
): () => void {
  if (typeof provider.resolve !== 'function' || answers.get(provider)?.known.has(`${kind}:${id}`)) {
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
