import type { KeptPassage } from '@codertapsu/editor-render/comments';
import type { Editor, JSONContent } from '@tiptap/core';

import type { CommentsProvider } from './models/comments-provider.model.js';
import type { CommentThread, PassageComment } from './models/comment-thread.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** How often the comments' chunk was asked for, and the loads that fail next. */
const chunk = vi.hoisted(() => ({ asked: 0, failures: 0 }));

vi.mock('./comments-chunk.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }

  return importOriginal();
});

async function until(check: () => boolean): Promise<void> {
  for (let waited = 0; !check(); waited += 10) {
    if (waited > 4000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Says how wide the editor is, as a page lays it out: jsdom lays nothing out. */
class FakeSizes {
  public static width = 700;
  public constructor(private readonly told: ResizeObserverCallback) {}
  public observe(): void {
    const { width } = { width: FakeSizes.width };
    queueMicrotask(() =>
      this.told([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver),
    );
  }
  public unobserve = (): void => undefined;
  public disconnect = (): void => undefined;
}

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value: string): JSONContent => ({ type: 'paragraph', content: [text(value)] });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const comment = (id: string, words: string, more: Partial<PassageComment> = {}): PassageComment => ({
  id,
  author: { id: 'mai', name: 'Nguyễn Mai' },
  content: doc(p(words)),
  createdAt: '2026-12-20T08:00:00Z',
  ...more,
});
const refused = (name: string) => Object.assign(new Error('a server’s own words'), { name });

/** The comments of a page as a host keeps them, in memory. */
class FakeComments implements CommentsProvider {
  public threads: CommentThread[] = [];
  public asked = 0;
  /** What the next call that writes is refused with. */
  public refusal: Error | null = null;
  public begun: { passage: KeptPassage; content: JSONContent }[] = [];
  private made = 0;

  public list(): Promise<readonly CommentThread[]> {
    this.asked += 1;

    return Promise.resolve(structuredClone(this.threads));
  }

  public begin(passage: KeptPassage, content: JSONContent): Promise<CommentThread> {
    return this.write(() => {
      this.begun.push({ passage, content });
      const id = `new-${(this.made += 1)}`;
      this.threads.push({
        id,
        ...passage,
        comments: [{ ...comment(`${id}-c`, ''), content, canEdit: true }],
        canResolve: true,
        canDelete: true,
      });

      return id;
    });
  }

  public answer(id: string, content: JSONContent): Promise<CommentThread> {
    return this.write(() => {
      this.put(id, ({ comments }) => ({
        resolvedAt: null,
        comments: [
          ...comments,
          { ...comment(`answer-${(this.made += 1)}`, ''), content, canEdit: true, canDelete: true },
        ],
      }));

      return id;
    });
  }

  public change(id: string, changed: string, content: JSONContent): Promise<CommentThread> {
    return this.write(() => {
      this.put(id, ({ comments }) => ({
        comments: comments.map((each) =>
          each.id === changed ? { ...each, content, editedAt: '2026-12-21T08:00:00Z' } : each,
        ),
      }));

      return id;
    });
  }

  public settle(id: string, resolved: boolean): Promise<CommentThread> {
    return this.write(() => {
      this.put(id, () => ({ resolvedAt: resolved ? '2026-12-21T08:00:00Z' : null }));

      return id;
    });
  }

  public removeComment(id: string, removed: string): Promise<CommentThread> {
    return this.write(() => {
      this.put(id, ({ comments }) => ({ comments: comments.filter((each) => each.id !== removed) }));

      return id;
    });
  }

  public async removeThread(id: string): Promise<void> {
    await this.write(() => id);
    this.threads = this.threads.filter((each) => each.id !== id);
  }

  private put(id: string, change: (thread: CommentThread) => Partial<CommentThread>): void {
    this.threads = this.threads.map((each) => (each.id === id ? { ...each, ...change(each) } : each));
  }

  private write(change: () => string): Promise<CommentThread> {
    if (this.refusal) {
      const { refusal } = this;
      this.refusal = null;

      return Promise.reject(refusal);
    }
    const id = change();

    return Promise.resolve(structuredClone(this.threads.find((each) => each.id === id)!));
  }
}

describe('comments on a note', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let comments: FakeComments;

  const editorOf = () =>
    (element.querySelector('.zre__content > .ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const list = () => document.querySelector<HTMLElement>('.zre-comments');
  const threads = () => [...(list()?.querySelectorAll<HTMLElement>('[data-thread]') ?? [])];
  const thread = (id: string) => threads().find((each) => each.dataset['thread'] === id)!;
  const composer = () =>
    list()?.querySelector<HTMLElement & { editor: Editor }>('.zre-comments__composer .ProseMirror') ?? null;
  const button = (label: string, inside: ParentNode = document) =>
    [...inside.querySelectorAll('button')].find(
      (each) => (each.getAttribute('aria-label') ?? each.textContent) === label,
    ) ?? null;
  const press = (label: string, inside?: ParentNode) => {
    const found = button(label, inside);
    if (!found) {
      throw new Error(`no button "${label}"`);
    }
    found.click();
  };
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const marked = (current = false) =>
    [...editorOf().view.dom.querySelectorAll(current ? '.zre-comment--current' : '.zre-comment')].map(
      (mark) => mark.textContent,
    );
  const select = (words: string) => {
    let from = -1;
    editorOf().state.doc.descendants((node, pos) => {
      const at = node.isText ? (node.text ?? '').indexOf(words) : -1;
      from = at >= 0 && from < 0 ? pos + at : from;
    });
    editorOf().commands.setTextSelection({ from, to: from + words.length });
  };
  const write = async (words: string) => {
    await until(() => composer() !== null);
    composer()!.editor.commands.setContent(doc(p(words)), { emitUpdate: true });
    await until(() => button('Send', list()!)?.getAttribute('aria-disabled') !== 'true' || words === '');
  };
  const mount = async (props: RichEditorProps = {}) => {
    mounted = mountEditor(element, {
      defaultValue: doc(p('Họp thứ hai lúc 9 giờ'), p('Mang hợp đồng cho khách')),
      host: { comments },
      ...props,
    });
    await until(() => mounted?.handle != null);
  };
  const more = async () => {
    press('More options');
    await until(() => document.querySelector('[data-item]') !== null);
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeSizes);
    FakeSizes.width = 700;
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    comments = new FakeComments();
    comments.threads = [
      {
        id: 't1',
        anchor: '',
        quote: 'hợp đồng',
        comments: [comment('c1', 'Bản nào?'), comment('c2', 'Bản mới nhất.', { canEdit: true, canDelete: true })],
        canResolve: true,
        canDelete: true,
      },
      { id: 't2', anchor: '', quote: '9 giờ', comments: [comment('c3', 'Hay 10 giờ?')], canResolve: true },
      {
        id: 'old',
        anchor: '',
        quote: 'thứ hai',
        comments: [comment('c4', 'Ổn.')],
        resolvedAt: '2026-12-20T09:00:00Z',
        canResolve: true,
      },
    ];
  });
  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  // First, before its code is in for good.
  it('come with the first note that has them, and are asked for again by a press where they could not be had', async () => {
    await mount({ host: {} });
    expect(button('Comments')).toBeNull();
    mounted?.destroy();
    await mount({ profile: 'comment' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(chunk.asked).toBe(0);
    expect(button('Comments')).toBeNull();
    mounted?.destroy();

    chunk.failures = 2;
    await mount();
    await until(() => chunk.asked === 1);
    expect(notice()).toBe('');
    press('Comments');
    await until(() => notice() === "Couldn't open the comments. Check your connection and try again.");
    expect(list()).toBeNull();
    press('Comments');
    await until(() => list() !== null);
    expect(chunk.asked).toBe(3);
  });

  it('are marked in the text and listed in its order, the resolved ones behind a button', async () => {
    await mount();
    await until(() => marked().length === 2);
    expect(marked()).toEqual(['9 giờ', 'hợp đồng']);
    await more();
    press('Comments (2)');
    await until(() => threads().length === 2);
    expect(threads().map((each) => each.querySelector('.zre-comments__quote')?.textContent)).toEqual([
      '9 giờ',
      'hợp đồng',
    ]);
    expect(thread('t1').textContent).toContain('Nguyễn Mai');
    expect(thread('t1').textContent).toContain('Bản nào?');

    press('Resolved (1)');
    await until(() => threads().length === 3);
    expect(button('Open again', thread('old'))).not.toBeNull();
    press('Open again', thread('old'));
    await until(() => marked().length === 3);
    expect(button('Resolved (0)')).toBeNull();
  });

  it('are begun on what is selected, sent with where it is, and read from then on', async () => {
    await mount();
    await until(() => marked().length === 2);
    select('cho khách');
    await until(() => button('Comment') !== null);
    press('Comment');
    await until(() => composer() !== null);
    expect(marked(true)).toEqual(['cho khách']);
    expect(button('Send', list()!)?.getAttribute('aria-disabled')).toBe('true');
    press('Send', list()!);
    expect(comments.begun).toEqual([]);

    await write('Khách nào?');
    press('Send', list()!);
    await until(() => threads().length === 3);
    expect(comments.begun).toHaveLength(1);
    expect(comments.begun[0]?.passage.quote).toBe('cho khách');
    expect(comments.begun[0]?.passage.anchor).toMatch(/^[\x20-\x7e]+$/);
    expect(comments.begun[0]?.content).toMatchObject(doc(p('Khách nào?')));
    expect(composer()).toBeNull();
    expect(marked(true)).toEqual(['cho khách']);
    // Nothing of it is in the document.
    expect(JSON.stringify(editorOf().getJSON())).not.toContain('Khách nào');
  });

  it('keep what was written where it could not be sent, say why, and have it there again after the list was closed', async () => {
    await mount();
    await until(() => marked().length === 2);
    select('cho khách');
    await until(() => button('Comment') !== null);
    press('Comment');
    await write('Khách nào?');
    comments.refusal = refused('QuotaExceededError');
    press('Send', list()!);
    await until(() => list()!.textContent.includes('There are as many comments here as there may be.'));
    expect(composer()?.textContent).toBe('Khách nào?');
    comments.refusal = refused('HttpErrorResponse');
    press('Send', list()!);
    await until(() => list()!.textContent.includes("Couldn't do that. Check your connection and try again."));
    expect(list()!.textContent).not.toContain('a server’s own words');

    press('Close');
    await until(() => list() === null);
    await more();
    press('Comments (2)');
    await until(() => composer()?.textContent === 'Khách nào?');
    press('Cancel', list()!);
    await until(() => composer() === null);
    expect(marked(true)).toEqual([]);
  });

  it('are answered, changed, resolved and deleted, a thread with its first comment, each asked about first', async () => {
    await mount();
    await until(() => marked().length === 2);
    expect(mounted!.handle!.openComments('t1')).toBe(true);
    await until(() => threads().length === 2);
    expect(marked(true)).toEqual(['hợp đồng']);

    press('Reply', thread('t1'));
    await write('Bản ngày 12.');
    composer()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await until(() => thread('t1').textContent.includes('Bản ngày 12.') && composer() === null);

    // A resolved one is open again, and drawn among the open ones, with nothing left to send.
    press('Resolved (1)');
    await until(() => thread('old') !== undefined);
    press('Reply', thread('old'));
    await write('Thật không?');
    press('Send', list()!);
    await until(() => button('Resolved (1)') === null && thread('old').textContent.includes('Thật không?'));
    expect(composer()).toBeNull();
    press('Resolve', thread('old'));
    await until(() => button('Resolved (1)') !== null);
    // A press anywhere on one reads it: what may be done with its comments shows.
    expect(button('Edit', thread('t1'))).toBeNull();
    thread('t1').click();
    await until(() => button('Edit', thread('t1')) !== null);
    press('Resolved (1)');
    await until(() => threads().length === 2);

    const second = thread('t1').querySelectorAll('.zre-comments__comment')[1]!;
    press('Edit', second);
    await until(() => composer()?.textContent === 'Bản mới nhất.');
    composer()!.editor.commands.setContent(doc(p('Bản cuối.')), { emitUpdate: true });
    await until(() => button('Save', list()!)?.getAttribute('aria-disabled') !== 'true');
    press('Save', list()!);
    await until(() => thread('t1').textContent.includes('Bản cuối.') && composer() === null);
    expect(thread('t1').textContent).toContain('edited');

    press('Delete', thread('t1').querySelectorAll('.zre-comments__comment')[1]!);
    await until(() => document.querySelector('[role="alertdialog"]') !== null);
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain('Delete this comment?');
    press('Keep');
    await until(() => document.querySelector('[role="alertdialog"]') === null);
    press('Delete', thread('t1').querySelectorAll('.zre-comments__comment')[1]!);
    await until(() => document.querySelector('[role="alertdialog"]') !== null);
    press('Delete', document.querySelector('[role="alertdialog"]')!);
    await until(() => !thread('t1').textContent.includes('Bản cuối.'));

    press('Delete', thread('t1').querySelector('.zre-comments__comment')!);
    await until(() => document.querySelector('[role="alertdialog"]') !== null);
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(
      'Delete this comment and the replies to it?',
    );
    press('Delete', document.querySelector('[role="alertdialog"]')!);
    await until(() => threads().length === 1);
    expect(marked()).toEqual(['9 giờ']);

    press('Resolve', thread('t2'));
    await until(() => threads().length === 0);
    expect(list()!.textContent).toContain('No comments yet. Select some text to comment on it.');
    expect(comments.threads.find(({ id }) => id === 't2')?.resolvedAt).toBeTruthy();
  });

  it('open at the thread the caret is in, those whose words are gone after the others', async () => {
    await mount({
      defaultValue: doc(p('Mang hợp đồng cho khách'), {
        type: 'image',
        attrs: { src: 'https://cdn.example.com/a.png' },
      }),
    });
    await until(() => marked().length === 1);
    // A click in the words puts the caret there, and opens nothing over the text that is written in.
    const { view } = editorOf();
    view.someProp('handleClick', (handle) => handle(view, 8, new MouseEvent('click', { button: 0 })));
    editorOf().commands.setTextSelection(8);
    await until(() => button('Comments on these words') !== null);
    expect(list()).toBeNull();
    press('Comments on these words');
    await until(() => threads().length > 0 && marked(true).length === 1);
    expect(thread('t1').getAttribute('aria-current')).toBe('true');
    // The other's words are not in this text: it says so, and comes last.
    expect(thread('t2').textContent).toContain('These words are not in the text any more.');
    expect(threads().at(-1)?.dataset['thread']).toBe('t2');
  });

  it('are not begun on what has no words, a picture say', async () => {
    await mount({
      defaultValue: doc({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }, p('Mang hợp đồng')),
    });
    await until(() => marked().length === 1);
    editorOf().commands.setNodeSelection(0);
    await until(() => button('Back') !== null);
    press('Back');
    await until(() => button('Comment') !== null);
    press('Comment');
    await until(() => notice() === 'Select some words to comment on them.');
    expect(list()).toBeNull();
  });

  it('stand beside a wide text, which a click in a passage opens, with the outline making way', async () => {
    FakeSizes.width = 1200;
    await mount({
      defaultValue: doc(
        { type: 'heading', attrs: { level: 1 }, content: [text('Kế hoạch')] },
        p('Mang hợp đồng cho khách'),
      ),
    });
    await until(() => marked().length === 1);
    await more();
    press('Outline');
    await until(() => element.querySelector('.zre-outline--panel') !== null);
    const { view } = editorOf();
    let at = 0;
    view.state.doc.descendants((node, pos) => {
      at = node.isText && node.text?.includes('hợp đồng') ? pos + 7 : at;
    });
    view.someProp('handleClick', (handle) => handle(view, at, new MouseEvent('click', { button: 0 })));
    await until(() => element.querySelector('.zre-comments-panel') !== null);
    expect(element.querySelector('.zre-outline--panel')).toBeNull();
    expect(marked(true)).toEqual(['hợp đồng']);
    // The text goes on being written in: the panel is no dialog.
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    list()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => element.querySelector('.zre-comments-panel') === null);
    await until(() => document.activeElement === view.dom);
    expect(marked(true)).toEqual([]);
  });

  it('are the host’s to open, also where the note is only read, and none’s where there are none', async () => {
    await mount({ readOnly: true });
    await until(() => marked().length === 2);
    expect(mounted!.handle!.openComments()).toBe(true);
    await until(() => threads().length === 2);
    mounted?.destroy();

    await mount({ host: {} });
    expect(mounted!.handle!.openComments()).toBe(false);
  });

  it('give the focus back as they close: to the editor, or to what the host opened them from', async () => {
    const own = document.body.appendChild(document.createElement('button'));
    await mount();
    await until(() => marked().length === 2);
    own.focus();
    mounted!.handle!.openComments();
    await until(() => list() !== null && document.activeElement === list());
    press('Close');
    await until(() => list() === null);
    expect(document.activeElement).toBe(own);

    await more();
    press('Comments (2)');
    await until(() => list() !== null && document.activeElement === list());
    press('Close');
    await until(() => document.activeElement === editorOf().view.dom);
  });

  it('speak the reader’s language, and say what a comment’s author no longer there is called', async () => {
    comments.threads = [{ id: 't1', anchor: '', quote: 'hợp đồng', comments: [comment('c1', 'Ừ', { author: null })] }];
    await mount({ host: { comments, i18n: { locale: () => 'vi', subscribe: () => () => undefined } } });
    await until(() => marked().length === 1);
    press('Bình luận');
    await until(() => threads().length === 1);
    expect(thread('t1').textContent).toContain('Người không còn ở đây');
    expect(button('Trả lời', thread('t1'))).not.toBeNull();
    // Nothing they may do is not offered.
    expect(button('Đã xong', thread('t1'))).toBeNull();
  });

  it('says that it could not be loaded, and asks again', async () => {
    const real = comments.list.bind(comments);
    comments.list = () => Promise.reject(new Error('offline'));
    await mount();
    await until(() => button('Comments') !== null);
    press('Comments');
    await until(() => (list()?.textContent ?? '').includes("Couldn't load the comments."));
    comments.list = real;
    press('Try again', list()!);
    await until(() => threads().length === 2);
    expect(list()!.textContent).not.toContain("Couldn't load");
  });
});
