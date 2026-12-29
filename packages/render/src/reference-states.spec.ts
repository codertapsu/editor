import type { ReferenceState } from './models/reference-state.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';
import { awaitReference, freshReference, knownReference, RESOLVE_CHUNK, STALE_AFTER } from './reference-states.js';

interface Asked {
  ids: readonly string[];
  signal: AbortSignal;
  answer: (states: Record<string, unknown>) => void;
  fail: () => void;
}

/** A provider whose resolve answers only when a test says so: each call, with its ids and signal. */
function fakeProvider() {
  const asked: Asked[] = [];
  const resolve = vi.fn(
    (ids: readonly string[], { signal }: { signal: AbortSignal }) =>
      new Promise<Record<string, ReferenceState>>((answer, reject) => {
        asked.push({
          ids: [...ids],
          signal,
          answer: (states) => answer(states as Record<string, ReferenceState>),
          fail: () => reject(new Error('Offline')),
        });
      }),
  );
  const provider: ReferenceStates = { resolve };

  return { provider, asked, resolve };
}

/** Lets the queued ids go out, and an answer come back. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const ids = (count: number, prefix = 't') => Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

describe('resolving chips', () => {
  it('asks once per kind for every chip drawn at the same moment', async () => {
    const { provider, asked } = fakeProvider();
    for (const id of ids(3)) {
      awaitReference(provider, 'task', id, () => undefined);
    }
    for (const id of ids(2, 'n')) {
      awaitReference(provider, 'note', id, () => undefined);
    }
    await settle();

    // One provider may serve both kinds: still one call each.
    expect(asked.map((call) => call.ids)).toEqual([
      ['t1', 't2', 't3'],
      ['n1', 'n2'],
    ]);
  });

  it('asks in chunks of 100 at most, and tells each chip its own answer', async () => {
    const { provider, asked } = fakeProvider();
    const told = new Map<string, ReferenceState | null>();
    for (const id of ids(250)) {
      awaitReference(provider, 'task', id, (state) => told.set(id, state));
    }
    await settle();

    expect(RESOLVE_CHUNK).toBe(100);
    expect(asked.map((call) => call.ids.length)).toEqual([100, 100, 50]);
    expect(new Set(asked.flatMap((call) => call.ids)).size).toBe(250);

    for (const call of asked) {
      call.answer(Object.fromEntries(call.ids.map((id) => [id, { access: true, label: `Task ${id}` }])));
    }
    await settle();
    expect(told.size).toBe(250);
    expect(told.get('t250')).toEqual({ access: true, label: 'Task t250' });
  });

  it('asks only about ids it does not know yet, and keeps what it was told', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', () => undefined);
    await settle();
    asked[0]?.answer({ t1: { access: true, label: 'Write the brief', status: 'done' } });
    await settle();

    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Write the brief', status: 'done' });
    // Another document with the same chip: answered from memory.
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    awaitReference(provider, 'task', 't2', () => undefined);
    await settle();

    expect(asked.map((call) => call.ids)).toEqual([['t1'], ['t2']]);
    expect(told).not.toHaveBeenCalled();
    // A note with the same id is another chip.
    expect(knownReference(provider, 'note', 't1')).toBeUndefined();
  });

  it('keeps answers per provider object', async () => {
    const first = fakeProvider();
    const second = fakeProvider();
    awaitReference(first.provider, 'task', 't1', () => undefined);
    await settle();
    first.asked[0]?.answer({ t1: { access: true } });
    await settle();

    awaitReference(second.provider, 'task', 't1', () => undefined);
    await settle();

    expect(second.asked.map((call) => call.ids)).toEqual([['t1']]);
  });

  it('shares a call on its way with every chip that waits for the same id', async () => {
    const { provider, asked } = fakeProvider();
    const first = vi.fn();
    const second = vi.fn();
    awaitReference(provider, 'task', 't1', first);
    await settle();
    awaitReference(provider, 'task', 't1', second);
    await settle();

    expect(asked).toHaveLength(1);
    asked[0]?.answer({ t1: { access: false } });
    await settle();
    expect(first).toHaveBeenCalledWith({ access: false });
    expect(second).toHaveBeenCalledWith({ access: false });
  });

  it('aborts a call once nothing waits for it, and drops what it might still say', async () => {
    const { provider, asked } = fakeProvider();
    const told = vi.fn();
    const stopFirst = awaitReference(provider, 'task', 't1', told);
    const stopSecond = awaitReference(provider, 'task', 't2', told);
    await settle();
    const [call] = asked;

    stopFirst();
    expect(call?.signal.aborted).toBe(false);
    stopSecond();
    expect(call?.signal.aborted).toBe(true);

    call?.answer({ t1: { access: true, label: 'Late' } });
    await settle();
    expect(told).not.toHaveBeenCalled();
    expect(knownReference(provider, 'task', 't1')).toBeUndefined();
  });

  it('never asks about a chip that went before its call went out', async () => {
    const { provider, asked } = fakeProvider();
    const stop = awaitReference(provider, 'task', 't1', () => undefined);
    awaitReference(provider, 'task', 't2', () => undefined);
    stop();
    await settle();

    expect(asked.map((call) => call.ids)).toEqual([['t2']]);
  });

  it('asks again after a failure on the next need only, never in a loop', async () => {
    vi.useFakeTimers();
    try {
      const { provider, asked, resolve } = fakeProvider();
      const told = vi.fn();
      awaitReference(provider, 'task', 't1', told);
      await vi.advanceTimersByTimeAsync(0);
      asked[0]?.fail();
      await vi.advanceTimersByTimeAsync(0);

      expect(told).toHaveBeenCalledWith(null);
      expect(knownReference(provider, 'task', 't1')).toBeUndefined();
      // An hour later, nothing has asked again by itself.
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(resolve).toHaveBeenCalledTimes(1);

      // The next need (the chip asking again) does.
      awaitReference(provider, 'task', 't1', told);
      await vi.advanceTimersByTimeAsync(0);
      expect(resolve).toHaveBeenCalledTimes(2);
      expect(asked[1]?.ids).toEqual(['t1']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing again about an id an answer left out, while that answer is fresh', async () => {
    const { provider, asked, resolve } = fakeProvider();
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    awaitReference(provider, 'task', 't2', told);
    await settle();
    asked[0]?.answer({ t1: { access: true, label: 'Ship the release' } });
    await settle();

    expect(told).toHaveBeenCalledWith(null);
    // Its stored label stays: known to have no state, and nothing asked again.
    expect(knownReference(provider, 'task', 't2')).toBeNull();
    const again = vi.fn();
    awaitReference(provider, 'task', 't2', again);
    await settle();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(again).not.toHaveBeenCalled();
  });

  it("reads the host's answer defensively: a label and a status only with access", async () => {
    const { provider, asked } = fakeProvider();
    const told = new Map<string, ReferenceState | null>();
    for (const id of ['t1', 't2', 't3', 't4', 't5', 'toString']) {
      awaitReference(provider, 'task', id, (state) => told.set(id, state));
    }
    await settle();
    asked[0]?.answer({
      t1: { access: true, label: '  Ship the release  ', status: 'done' },
      t2: { access: false, label: 'Someone else’s plan', status: 'open' },
      t3: { label: 'No access field' },
      t4: { access: true, label: '   ', status: 'archived' },
    });
    await settle();

    expect(Object.fromEntries(told)).toEqual({
      t1: { access: true, label: 'Ship the release', status: 'done' },
      t2: { access: false },
      t3: null,
      t4: { access: true },
      // Left out of the answer, or only on its prototype: no state, the stored label stays.
      t5: null,
      toString: null,
    });
  });

  it('takes a picture only with access, its size, and an address an <img> may load', async () => {
    const provider: ReferenceStates = {
      resolve: async () => ({
        whole: { access: true, picture: { src: 'https://cdn.example/a.png', width: 1600, height: 900, more: 1 } },
        path: { access: true, picture: { src: '/files/a/inline', width: 480, height: 270 } },
        denied: { access: false, picture: { src: 'https://cdn.example/b.png', width: 1600, height: 900 } },
        script: { access: true, picture: { src: 'javascript:alert(1)', width: 1600, height: 900 } },
        data: { access: true, picture: { src: 'data:image/png;base64,AAAA', width: 1600, height: 900 } },
        flat: { access: true, picture: { src: 'https://cdn.example/c.png', width: 1600, height: 0 } },
        words: { access: true, picture: { src: 'https://cdn.example/d.png', width: '1600', height: '900' } },
        none: { access: true, picture: null },
      }),
    } as unknown as ReferenceStates;
    const ids = ['whole', 'path', 'denied', 'script', 'data', 'flat', 'words', 'none'];
    ids.forEach((id) => awaitReference(provider, 'drawing', id, () => undefined));
    await settle();

    expect(ids.map((id) => knownReference(provider, 'drawing', id)?.picture)).toEqual([
      { src: 'https://cdn.example/a.png', width: 1600, height: 900 },
      { src: '/files/a/inline', width: 480, height: 270 },
      ...Array.from({ length: 6 }, () => undefined),
    ]);
  });

  it('asks nothing of a provider without resolve', async () => {
    const told = vi.fn();
    const provider: ReferenceStates = {};
    const stop = awaitReference(provider, 'task', 't1', told);
    await settle();
    stop();

    expect(told).not.toHaveBeenCalled();
    expect(knownReference(provider, 'task', 't1')).toBeUndefined();
  });
});

describe('resolving chips as their answers age', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Lets the queued ids go out, and an answer come back, with the clock where it is. */
  const tick = () => vi.advanceTimersByTimeAsync(0);
  const nothing = () => undefined;

  it('asks nothing for an answer under a minute old, and once at the next need after that', async () => {
    const { provider, asked, resolve } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Write the brief', status: 'open' } });
    await tick();
    expect(STALE_AFTER).toBe(60_000);

    // A need just inside the minute: answered from memory.
    await vi.advanceTimersByTimeAsync(59_999);
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(told).not.toHaveBeenCalled();

    // Stale at 61 s, yet nothing asks by itself, an hour on either: only a need does.
    await vi.advanceTimersByTimeAsync(1_001);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(resolve).toHaveBeenCalledTimes(1);
    awaitReference(provider, 'task', 't1', told);
    await tick();
    expect(asked.map((call) => call.ids)).toEqual([['t1'], ['t1']]);
    asked[1]?.answer({ t1: { access: true, label: 'Write the brief', status: 'done' } });
    await tick();
    expect(told).toHaveBeenCalledWith({ access: true, label: 'Write the brief', status: 'done' });

    // Fresh again from that answer on.
    await vi.advanceTimersByTimeAsync(30_000);
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('asks about every stale id of one need in one call per kind, and not about a fresh one', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    awaitReference(provider, 'task', 't2', nothing);
    awaitReference(provider, 'note', 'n1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true }, t2: { access: true } });
    asked[1]?.answer({ n1: { access: true } });
    await tick();
    // Another chip, drawn half a minute later.
    await vi.advanceTimersByTimeAsync(30_000);
    awaitReference(provider, 'task', 't3', nothing);
    await tick();
    asked[2]?.answer({ t3: { access: true } });
    await tick();

    // A need for every chip at 61 s, one new among them.
    await vi.advanceTimersByTimeAsync(31_000);
    for (const id of ['t1', 't2', 't3', 't4']) {
      awaitReference(provider, 'task', id, nothing);
    }
    awaitReference(provider, 'note', 'n1', nothing);
    await tick();

    expect(asked.slice(3).map((call) => call.ids)).toEqual([['t1', 't2', 't4'], ['n1']]);
  });

  it('gives the old answer while it is asked for again, and the new one once it comes', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship it', status: 'open' } });
    await tick();

    await vi.advanceTimersByTimeAsync(61_000);
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    await tick();
    expect(asked).toHaveLength(2);
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it', status: 'open' });

    asked[1]?.answer({ t1: { access: true, label: 'Ship it', status: 'done' } });
    await tick();
    expect(told).toHaveBeenCalledWith({ access: true, label: 'Ship it', status: 'done' });
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it', status: 'done' });
  });

  it('keeps the old answer where asking again fails, and asks again at the next need only', async () => {
    const { provider, asked, resolve } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship it', status: 'open' } });
    await tick();

    await vi.advanceTimersByTimeAsync(61_000);
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    await tick();
    asked[1]?.fail();
    await tick();

    expect(told).toHaveBeenCalledWith(null);
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it', status: 'open' });
    // Never in a loop: an hour on, nothing has asked again by itself.
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(resolve).toHaveBeenCalledTimes(2);
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(3);
  });

  it('keeps the old answer where asking again is aborted, as nothing waits for it any more', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship it', status: 'open' } });
    await tick();

    await vi.advanceTimersByTimeAsync(61_000);
    const stop = awaitReference(provider, 'task', 't1', nothing);
    await tick();
    stop();
    expect(asked[1]?.signal.aborted).toBe(true);
    asked[1]?.answer({ t1: { access: true, label: 'Ship it', status: 'done' } });
    await tick();

    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it', status: 'open' });
    // Still stale: the next need asks.
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    expect(asked).toHaveLength(3);
  });

  it('turns "No access" into a title once access is granted and the answer asked for again', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: false } });
    await tick();
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: false });

    await vi.advanceTimersByTimeAsync(61_000);
    const told = vi.fn();
    awaitReference(provider, 'task', 't1', told);
    await tick();
    asked[1]?.answer({ t1: { access: true, label: 'Plan the launch', status: 'open' } });
    await tick();

    expect(told).toHaveBeenCalledWith({ access: true, label: 'Plan the launch', status: 'open' });
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Plan the launch', status: 'open' });
  });

  it('asks again about an id an answer left out, once that answer is a minute old', async () => {
    const { provider, asked, resolve } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    awaitReference(provider, 'task', 't2', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship the release' } });
    await tick();
    expect(knownReference(provider, 'task', 't2')).toBeNull();

    await vi.advanceTimersByTimeAsync(30_000);
    awaitReference(provider, 'task', 't2', nothing);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(1);

    // Access may have been granted since: asked about alone, as nothing needs t1.
    await vi.advanceTimersByTimeAsync(31_000);
    const told = vi.fn();
    awaitReference(provider, 'task', 't2', told);
    await tick();
    expect(asked[1]?.ids).toEqual(['t2']);
    asked[1]?.answer({ t2: { access: true, label: 'Hire a designer' } });
    await tick();
    expect(told).toHaveBeenCalledWith({ access: true, label: 'Hire a designer' });
    expect(knownReference(provider, 'task', 't2')).toEqual({ access: true, label: 'Hire a designer' });
  });

  it('gives an answer as fresh for a minute only, which knownReference gives on', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    awaitReference(provider, 'task', 't2', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship it' } });
    await tick();

    expect(freshReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it' });
    // Left out: no state, freshly.
    expect(freshReference(provider, 'task', 't2')).toBeNull();
    expect(freshReference(provider, 'task', 't3')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(59_999);
    expect(freshReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it' });

    await vi.advanceTimersByTimeAsync(1);
    expect(freshReference(provider, 'task', 't1')).toBeUndefined();
    expect(freshReference(provider, 'task', 't2')).toBeUndefined();
    expect(knownReference(provider, 'task', 't1')).toEqual({ access: true, label: 'Ship it' });
    expect(knownReference(provider, 'task', 't2')).toBeNull();
  });

  it('takes no answer as fresh for longer where the clock is set back', async () => {
    const { provider, asked } = fakeProvider();
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    asked[0]?.answer({ t1: { access: true, label: 'Ship it' } });
    await tick();

    vi.setSystemTime(Date.now() - 2 * 60_000);
    awaitReference(provider, 'task', 't1', nothing);
    await tick();
    expect(asked).toHaveLength(2);
  });
});
