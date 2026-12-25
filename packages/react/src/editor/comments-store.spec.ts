import type { CommentThread } from '../models/comment-thread.model.js';
import type { CommentsProvider } from '../models/comments-provider.model.js';

import { CommentsStore } from './comments-store.js';

const thread = (id: string, ...said: string[]): CommentThread => ({
  id,
  anchor: '{}',
  quote: 'chữ',
  comments: said.map((content, at) => ({ id: `${id}-${at}`, author: null, content, createdAt: at })),
});

describe('the comments of a document', () => {
  let kept: CommentThread[];
  let tell: (() => void) | null;
  let provider: { [Key in keyof Required<CommentsProvider>]: ReturnType<typeof vi.fn> };
  let store: CommentsStore;

  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const known = () =>
    store.state.get().threads?.map(({ id, comments }) => [id, ...comments.map((each) => each.content)]);
  const open = async () => {
    store = new CommentsStore(provider as unknown as CommentsProvider);
    await settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    kept = [thread('a', 'Một')];
    tell = null;
    provider = {
      list: vi.fn(async () => [...kept]),
      begin: vi.fn(async (_passage, content) => thread('new', content as string)),
      answer: vi.fn(async (id, content) => thread(id as string, 'Một', content as string)),
      change: vi.fn(async (id, _comment, content) => thread(id as string, content as string)),
      settle: vi.fn(async (id, resolved) => ({ ...thread(id as string, 'Một'), resolvedAt: resolved ? 1 : null })),
      removeComment: vi.fn(async () => undefined),
      removeThread: vi.fn(async () => undefined),
      subscribe: vi.fn((changed) => {
        tell = changed as () => void;

        return () => (tell = null);
      }),
      mentions: vi.fn(),
    };
  });
  afterEach(() => {
    store.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('are asked for at once, and again as the host tells of a change, once for several', async () => {
    store = new CommentsStore(provider as unknown as CommentsProvider);
    expect(store.state.get()).toEqual({ threads: null, failed: false });
    await settle();
    expect(known()).toEqual([['a', 'Một']]);

    kept.push(thread('b', 'Hai'));
    tell?.();
    tell?.();
    await settle(300);
    expect(known()).toEqual([
      ['a', 'Một'],
      ['b', 'Hai'],
    ]);
    expect(provider.list).toHaveBeenCalledTimes(2);
  });

  it('are asked for again as the page is shown again, and never once it is closed', async () => {
    await open();
    const show = (state: 'hidden' | 'visible') => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    };
    show('hidden');
    await settle(300);
    expect(provider.list).toHaveBeenCalledTimes(1);
    show('visible');
    await settle(300);
    expect(provider.list).toHaveBeenCalledTimes(2);

    tell?.();
    store.destroy();
    await settle(300);
    expect(tell).toBeNull();
    expect(provider.list).toHaveBeenCalledTimes(2);
  });

  it('stand as they were known where they cannot be asked for, and say so', async () => {
    await open();
    provider.list.mockRejectedValueOnce(new Error('Offline'));
    await store.ask();
    expect(store.state.get().failed).toBe(true);
    expect(known()).toEqual([['a', 'Một']]);
    await store.ask();
    expect(store.state.get().failed).toBe(false);
  });

  it('change as the host answers', async () => {
    await open();
    await store.begin({ anchor: '{}', quote: 'chữ' }, 'Mới' as never);
    await store.answer('a', 'Trả lời' as never);
    expect(known()).toEqual([
      ['a', 'Một', 'Trả lời'],
      ['new', 'Mới'],
    ]);
    // An answer with no thread in it: the comment goes from the one known.
    await store.removeComment('a', 'a-0');
    expect(known()?.[0]).toEqual(['a', 'Trả lời']);
    await store.settle('a', true);
    expect(store.state.get().threads?.[0]).toMatchObject({ id: 'a', resolvedAt: 1 });
    await store.change('a', 'a-0', 'Sửa' as never);
    await store.removeThread('new');
    expect(known()).toEqual([['a', 'Sửa']]);
  });

  it('are asked for anew where the answer may be from before a change made here', async () => {
    await open();
    let late: (threads: CommentThread[]) => void = () => undefined;
    provider.list.mockImplementationOnce(() => new Promise((answer) => (late = answer)));
    void store.ask();
    await store.begin({ anchor: '{}', quote: 'chữ' }, 'Mới' as never);
    kept.push(thread('new', 'Mới'));
    late([thread('a', 'Một')]);
    await settle();
    // Never without the one just written.
    expect(known()?.map(([id]) => id)).toEqual(['a', 'new']);
    await settle(300);
    expect(provider.list).toHaveBeenCalledTimes(3);
    expect(known()?.map(([id]) => id)).toEqual(['a', 'new']);
  });

  it('leave nothing changed where the host refuses, and give its reason to whoever asked', async () => {
    await open();
    provider.answer.mockRejectedValueOnce(Object.assign(new Error(), { name: 'QuotaExceededError' }));

    await expect(store.answer('a', 'Thêm' as never)).rejects.toMatchObject({ name: 'QuotaExceededError' });
    expect(known()).toEqual([['a', 'Một']]);
  });

  it('call off a question a newer one replaces', async () => {
    const signals: AbortSignal[] = [];
    provider.list.mockImplementation(({ signal }: { signal: AbortSignal }) => {
      signals.push(signal);

      return new Promise(() => undefined);
    });
    await open();
    void store.ask();

    expect(signals.map(({ aborted }) => aborted)).toEqual([true, false]);
  });
});
