import { docToDisplayHtml } from '@codertapsu/editor-render';
import type { KeptPassage } from '@codertapsu/editor-render/comments';
import type { Editor, JSONContent } from '@tiptap/core';

import type { CommentsProvider } from './models/comments-provider.model.js';
import type { CommentThread } from './models/comment-thread.model.js';
import type { MountCommentsOptions } from './models/mount-comments-options.model.js';
import type { MountedComments } from './models/mounted-comments.model.js';
import { mountComments } from './mount-comments.js';

async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 4000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const p = (value: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text: value }] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

describe('comments on a read view', () => {
  let root: HTMLElement;
  let mounted: MountedComments;
  let threads: CommentThread[];
  let begun: KeptPassage[];
  let changed: () => void;
  const counts: number[] = [];
  /** Each time the host was asked for all of them. */
  const asks: number[] = [];

  const provider: Pick<CommentsProvider, 'begin' | 'list' | 'subscribe'> = {
    list: () => {
      asks.push(threads.length);

      return Promise.resolve(structuredClone(threads));
    },
    begin: (passage, content) => {
      begun.push(passage);
      const thread: CommentThread = {
        id: `t${threads.length + 1}`,
        ...passage,
        comments: [{ id: 'mine', author: { id: 'me', name: 'Lan' }, content, createdAt: Date.now() }],
      };
      threads.push(thread);

      return Promise.resolve(thread);
    },
    subscribe: (told) => {
      changed = told;

      return () => (changed = () => undefined);
    },
  };
  const draw = (...content: JSONContent[]) => {
    root.innerHTML = docToDisplayHtml(doc(...content));
  };
  const mount = (options: Partial<MountCommentsOptions> = {}) => {
    mounted = mountComments(root, {
      provider: provider as CommentsProvider,
      onCount: (count) => counts.push(count),
      ...options,
    });
  };
  const marked = (current = false) =>
    [...root.querySelectorAll(current ? '.zdoc-comment--current' : '.zdoc-comment')].map((mark) => mark.textContent);
  const list = () => document.querySelector<HTMLElement>('.zre-comments');
  const offer = () => document.querySelector<HTMLButtonElement>('.zre-comments-offer');
  const select = (words: string) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const at = node.data.indexOf(words);
      if (at >= 0) {
        getSelection()?.setBaseAndExtent(node, at, node, at + words.length);
        document.dispatchEvent(new Event('selectionchange'));

        return;
      }
    }
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect(100, 200, 50, 20);
    document.elementFromPoint = () => null;
  });
  beforeEach(() => {
    root = document.body.appendChild(document.createElement('div'));
    counts.length = 0;
    begun = [];
    threads = [
      {
        id: 't1',
        anchor: '',
        quote: 'hợp đồng',
        comments: [{ id: 'c1', author: { id: 'mai', name: 'Mai' }, content: doc(p('Bản nào?')), createdAt: 0 }],
      },
    ];
    draw(p('Mang hợp đồng cho khách'));
  });
  afterEach(() => {
    mounted.destroy();
    document.body.replaceChildren();
    getSelection()?.removeAllRanges();
  });

  it('are marked in it, told how many they are, and opened by a press on one or by the page', async () => {
    mount();
    await until(() => marked().length === 1);
    expect(marked()).toEqual(['hợp đồng']);
    expect(counts).toEqual([1]);
    root.querySelector<HTMLElement>('.zdoc-comment')!.click();
    await until(() => list() !== null);
    await until(() => list()!.textContent.includes('Bản nào?'));
    expect(marked(true)).toEqual(['hợp đồng']);
    const close = [...document.querySelectorAll('button')].find((each) => each.textContent === 'Close')!;
    close.click();
    await until(() => list() === null);
    expect(marked(true)).toEqual([]);

    mounted.open('t1');
    await until(() => list() !== null);
    expect(marked(true)).toEqual(['hợp đồng']);
  });

  it('are begun by a button under the words selected, marked meanwhile', async () => {
    mount();
    await until(() => marked().length === 1);
    select('cho khách');
    await until(() => offer() !== null);
    expect([offer()!.style.left, offer()!.style.top]).toEqual(['125px', '248px']);
    // A finger on the button may take the selection away.
    getSelection()?.removeAllRanges();
    offer()!.click();
    await until(() => document.querySelector('.zre-comments__composer .ProseMirror') !== null);
    expect(offer()).toBeNull();
    expect(marked(true)).toEqual(['cho khách']);

    const { editor } = document.querySelector<HTMLElement & { editor: Editor }>(
      '.zre-comments__composer .ProseMirror',
    )!;
    editor.commands.setContent(doc(p('Khách nào?')), { emitUpdate: true });
    const send = () => [...document.querySelectorAll('button')].find((each) => each.textContent === 'Send')!;
    await until(() => send().getAttribute('aria-disabled') !== 'true');
    send().click();
    await until(() => counts.at(-1) === 2);
    expect(begun.map(({ quote }) => quote)).toEqual(['cho khách']);
    await until(() => marked(true).join() === 'cho khách');
    expect(marked()).toEqual(['hợp đồng', 'cho khách']);
  });

  it('take the button away with the selection', async () => {
    mount();
    select('khách');
    await until(() => offer() !== null);
    getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    await until(() => offer() === null);
  });

  it('are found again once the page is drawn anew, and as others comment', async () => {
    mount();
    await until(() => marked().length === 1);
    draw(p('Nhớ mang bản hợp đồng ấy'));
    expect(marked()).toEqual([]);
    mounted.refresh();
    expect(marked()).toEqual(['hợp đồng']);

    // Asked again, and the same as before.
    const asked = asks.length;
    changed();
    await until(() => asks.length > asked);
    threads = [...threads, { ...threads[0]!, id: 't2', quote: 'Nhớ mang' }];
    changed();
    await until(() => marked().length === 2);
    expect(counts).toEqual([1, 2]);
  });

  it('open a link in them the way the page opens links, and leave a press with a key held to the browser', async () => {
    const link = (href: string, value: string) => ({
      type: 'text',
      text: value,
      marks: [{ type: 'link', attrs: { href } }],
    });
    threads[0] = {
      ...threads[0]!,
      comments: [
        {
          id: 'c1',
          author: null,
          content: doc({ type: 'paragraph', content: [link('https://example.com/hop-dong', 'bản này')] }),
          createdAt: 0,
        },
      ],
    };
    const openUrl = vi.fn();
    mount({ host: { openUrl } });
    mounted.open('t1');
    await until(() => list()?.querySelector('a') != null);
    const press = (init: MouseEventInit = {}) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      // Only so that jsdom goes nowhere: what is asked is whether it was kept from the browser by then.
      const kept: boolean[] = [];
      window.addEventListener(
        'click',
        (heard) => {
          kept.push(heard.defaultPrevented);
          heard.preventDefault();
        },
        { once: true },
      );
      list()!.querySelector('a')!.dispatchEvent(event);

      return kept[0];
    };

    expect(press()).toBe(true);
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/hop-dong', 'link');
    expect(press({ ctrlKey: true })).toBe(false);
    expect(openUrl).toHaveBeenCalledTimes(1);

    mounted.destroy();
    mount();
    mounted.open('t1');
    await until(() => list()?.querySelector('a') != null);
    expect(press()).toBe(false);
  });

  it('take no room on the page: what they are drawn in has no box', () => {
    mount();
    const added = document.body.lastElementChild as HTMLElement;
    expect(added).not.toBe(root);
    expect(added.style.display).toBe('contents');
  });

  it('leave the read view as it was drawn, and speak the reader’s language', async () => {
    const drawn = root.innerHTML;
    mount({ host: { i18n: { locale: () => 'vi', subscribe: () => () => undefined } } });
    await until(() => marked().length === 1);
    mounted.open();
    await until(() => list() !== null);
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Bình luận');
    expect(list()!.textContent).toContain('Trả lời');
    mounted.destroy();
    expect(root.innerHTML).toBe(drawn);
    expect(document.body.children).toHaveLength(1);
  });
});
