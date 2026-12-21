import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { NodeSelection } from '@tiptap/pm/state';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorHandle } from './models/rich-editor-handle.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import type { UploadOptions } from './models/upload-options.model.js';
import { mountEditor } from './mount-editor.js';
import { PROGRESS_NOTICE_MS } from './use-uploads.js';

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** An upload the host was asked for, which the test settles. */
interface Asked {
  file: File;
  options: UploadOptions;
  resolve: (src: string) => void;
  reject: (error: unknown) => void;
}

const MEDIA = ['image', 'video', 'file'] as const;

/** A file of `size` bytes. */
const file = (name: string, type: string, size = 16): File => new File([new Uint8Array(size)], name, { type });

/** The blocks of a document, as `type:what` (a picture's address, a file's name, a line's text), at any depth. */
function blocks(doc: JSONContent): string[] {
  return (doc.content ?? []).flatMap((node): string[] => {
    const attrs = node.attrs ?? {};
    switch (node.type) {
      case 'image':
      case 'video':
        return [`${node.type}:${String(attrs['src'])}`];
      case 'file':
        return [`file:${String(attrs['name'])}`];
      case 'paragraph':
        return [`p:${(node.content ?? []).map((child) => child.text ?? '').join('')}`];
      default:
        return [`${node.type}`, ...blocks(node)];
    }
  });
}

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });

const TWO_LINES: JSONContent = { type: 'doc', content: [p('Một'), p('Hai')] };

const IMAGE_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'image', attrs: { src: 'https://example.com/old.png', alt: 'Cũ' } }],
};

describe('uploads in the editor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let asked: Asked[];
  // Editors a test builds besides the mounted one: a collaborator's.
  let others: Editor[];
  // The local URLs made for previews, and those revoked.
  let previews: string[];
  let revoked: string[];
  const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  /** A host's upload that waits for the test to settle it. */
  const upload = (input: File, options: UploadOptions) =>
    new Promise<string>((resolve, reject) => {
      asked.push({ file: input, options, resolve, reject });
    });

  beforeAll(() => {
    // ProseMirror scrolls the selection into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    // jsdom makes no local URLs: these stand in, and say which were let go.
    URL.createObjectURL = () => {
      const url = `blob:preview-${previews.length}`;
      previews.push(url);

      return url;
    };
    URL.revokeObjectURL = (url) => {
      revoked.push(url);
    };
  });

  afterAll(() => {
    URL.createObjectURL = objectUrls.create;
    URL.revokeObjectURL = objectUrls.revoke;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    asked = [];
    others = [];
    previews = [];
    revoked = [];
  });

  afterEach(() => {
    mounted?.destroy();
    others.forEach((other) => other.destroy());
    element.remove();
  });

  const mount = async (props: RichEditorProps): Promise<RichEditorHandle> => {
    mounted = mountEditor(element, props);
    await until(() => mounted?.handle != null);

    return mounted.handle!;
  };
  const tiptap = (): Editor => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const notice = (): string => element.querySelector('.zre__notice')?.textContent ?? '';
  /**
   * Waits for the notice under the editor to say `text`: the root draws it a
   * moment after what it tells of, which a busy machine may draw after the
   * change a spec waited for.
   */
  const noticeSays = async (text: string): Promise<void> => {
    await until(() => notice() === text).catch(() => undefined);
    expect(notice()).toBe(text);
  };
  const button = (label: string): HTMLButtonElement | null =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  /** The files a picker's dialog hands back. */
  const choose = (media: (typeof MEDIA)[number], files: File[]) => {
    const input = element.querySelectorAll<HTMLInputElement>('input[type="file"]')[MEDIA.indexOf(media)]!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** The "+" sheet opened where the selection is, and its item (`image`, `carousel`…) pressed. */
  const pickFromSheet = async (item: string) => {
    button('Insert')!.click();
    const choice = () => document.querySelector<HTMLButtonElement>(`.zre-sheet [data-item="${item}"]`);
    await until(() => choice() !== null);
    choice()!.click();
  };
  /** Where the line with `text` ends, in this editor or `editor`. */
  const endOf = (text: string, editor: Editor = tiptap()): number => {
    let end = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent === text) {
        end = pos + 1 + node.content.size;
      }

      return end < 0;
    });

    return end;
  };
  const cards = (): HTMLElement[] => Array.from(element.querySelectorAll<HTMLElement>('.zre-upload'));
  const action = (card: HTMLElement, name: 'cancel' | 'retry' | 'remove') =>
    card.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
  /**
   * What the editor shows, at the top level: lines as `p:text`, pictures as
   * `image:src`, each card as `card:name`, a slider as `carousel[…]`.
   */
  const shown = (parent: Element = tiptap().view.dom): string[] =>
    Array.from(parent.children).flatMap((child): string[] => {
      if (child.classList.contains('zre-upload')) {
        return [`card:${child.querySelector('.zre-upload__name')?.textContent ?? ''}`];
      }
      if (child.tagName === 'P') {
        return [`p:${child.textContent ?? ''}`];
      }
      if (child.classList.contains('zre-media')) {
        return [`image:${child.querySelector('img')?.getAttribute('src') ?? ''}`];
      }
      const strip = child.querySelector('div[data-type="carousel"]');

      return strip ? [`carousel[${shown(strip).join(' ')}]`] : [child.tagName.toLowerCase()];
    });

  it('takes a host written for the file alone', async () => {
    const host: EditorHost = { upload: (picked: File) => Promise.resolve(`/uploads/${picked.name}`) };
    const handle = await mount({ host, defaultValue: '<p>Một</p>', autoFocus: true });

    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => blocks(handle.getJSON()).includes('image:/uploads/ảnh.png'));

    // A line after it, as after any block put last.
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'image:/uploads/ảnh.png', 'p:']);
  });

  it('shows a card while the file uploads, and nothing in the document until it is in', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    const before = handle.getJSON();

    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    expect(asked[0]!.options.kind).toBe('image');
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'card:ảnh.png']);
    const [card] = cards();
    const bar = card!.querySelector('[role="progressbar"]')!;
    // Its preview is the file itself, by a local URL that only the card has.
    expect(card!.querySelector('img')?.getAttribute('src')).toBe('blob:preview-0');
    expect(bar.hasAttribute('aria-valuenow')).toBe(false);
    expect(handle.getJSON()).toEqual(before);
    expect(JSON.stringify(handle.getJSON())).not.toContain('blob:');
    expect(tiptap().can().undo()).toBe(false);

    asked[0]!.options.onProgress(0.4);
    expect(bar.getAttribute('aria-valuenow')).toBe('40');
    expect(handle.getJSON()).toEqual(before);
    // Told again and again within the same whole percent, as a host may be with every event its request
    // gives: the card is not drawn again. The next percent is.
    const drawn = new MutationObserver(() => undefined);
    drawn.observe(card!, { attributes: true, childList: true, characterData: true, subtree: true });
    for (let step = 1; step < 10; step += 1) {
      asked[0]!.options.onProgress(0.4 + step / 1000);
    }
    expect(drawn.takeRecords()).toEqual([]);
    asked[0]!.options.onProgress(0.41);
    expect(bar.getAttribute('aria-valuenow')).toBe('41');
    expect(drawn.takeRecords()).not.toEqual([]);
    drawn.disconnect();

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/a.png', 'p:']);
    expect(revoked).toEqual(['blob:preview-0']);
    // Selected once in, as before cards; one undo step takes it out again.
    expect(tiptap().state.selection).toBeInstanceOf(NodeSelection);
    expect(tiptap().commands.undo()).toBe(true);
    expect(handle.getJSON()).toEqual(before);
  });

  it('keeps a card where it was through edits before it, and goes where the selection is once its place is deleted', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    // Typed before it, the selection elsewhere: the card stays after "Hai".
    tiptap().commands.insertContentAt(1, 'Đầu ');
    tiptap().commands.setTextSelection(1);
    expect(shown()).toEqual(['p:Đầu Một', 'p:Hai', 'card:ảnh.png']);

    // "Hai" deleted with the selection in "Đầu Một": the card goes there.
    tiptap().commands.setTextSelection(endOf('Đầu Một'));
    const hai = endOf('Đầu Một') + 1;
    tiptap().commands.deleteRange({ from: hai, to: hai + 5 });
    expect(shown()).toEqual(['p:Đầu Một', 'card:ảnh.png']);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Đầu Một', 'image:https://example.com/a.png', 'p:']);
  });

  it("keeps a card where it was through a collaborator's edit before it", async () => {
    const mine = new Doc();
    const theirs = new Doc();
    const relay = {};
    for (const [from, to] of [
      [mine, theirs],
      [theirs, mine],
    ] as const) {
      from.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== relay) {
          applyUpdate(to, update, relay);
        }
      });
    }
    seedYDoc(mine, TWO_LINES);
    const collaboration = collaborationExtensions({
      doc: mine,
      field: 'zdoc',
      provider: { awareness: new Awareness(mine) },
      user: { id: 'u1', name: 'An', color: '#0a7cff' },
    });
    const handle = await mount({ host: { upload }, collaboration });
    const other = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ undoRedo: false }),
        Collaboration.configure({ document: theirs, field: 'zdoc' }),
      ],
    });
    others.push(other);
    await until(() => endOf('Hai') > 0);
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);
    tiptap().commands.setTextSelection(1);

    // They add a line at the top, and type in "Một": the card stays after "Hai".
    other.commands.insertContentAt(0, p('Trước'));
    other.commands.insertContentAt(endOf('Một', other), '!');
    await until(() => tiptap().state.doc.firstChild?.textContent === 'Trước');
    expect(shown()).toEqual(['p:Trước', 'p:Một!', 'p:Hai', 'card:ảnh.png']);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Trước', 'p:Một!', 'p:Hai', 'image:https://example.com/a.png', 'p:']);
    // They see the picture, never the card.
    await until(() => blocks(other.getJSON()).includes('image:https://example.com/a.png'));
  });

  it('calls the upload off with Cancel, and an abort is no failure', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const before = handle.getJSON();
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    // Reached with Tab: once the card goes, the focus is the editor's, not the page's.
    action(cards()[0]!, 'cancel').focus();
    action(cards()[0]!, 'cancel').click();
    expect(asked[0]!.options.signal.aborted).toBe(true);
    expect(cards()).toEqual([]);
    expect(revoked).toEqual(['blob:preview-0']);
    expect(document.activeElement).toBe(tiptap().view.dom);

    // As a host's upload rejects once aborted: nothing is said, nothing comes back.
    asked[0]!.reject(new DOMException('Aborted', 'AbortError'));
    await pause(20);
    expect(cards()).toEqual([]);
    expect(notice()).toBe('');
    expect(handle.getJSON()).toEqual(before);
  });

  it('says a file did not go, and sends the same file again on Retry', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('file');
    choose('file', [file('bảng.pdf', 'application/pdf', 300)]);
    await until(() => asked.length === 1);
    expect(asked[0]!.options.kind).toBe('file');
    // A file's card has no preview.
    expect(cards()[0]!.querySelector('img')).toBeNull();

    asked[0]!.reject(new Error('offline'));
    await until(() => cards()[0]?.dataset['phase'] === 'failed');
    const card = cards()[0]!;
    expect(card.querySelector('.zre-upload__status')?.textContent).toBe("Couldn't upload.");
    expect([action(card, 'cancel').hidden, action(card, 'retry').hidden, action(card, 'remove').hidden]).toEqual([
      true,
      false,
      false,
    ]);
    expect(card.querySelector<HTMLElement>('[role="progressbar"]')!.hidden).toBe(true);

    // Reached with Tab: the focus moves on to Cancel, which takes Retry's place.
    action(card, 'retry').focus();
    action(card, 'retry').click();
    await until(() => asked.length === 2);
    expect(asked[1]!.file).toBe(asked[0]!.file);
    expect(card.dataset['phase']).toBe('uploading');
    expect(action(card, 'cancel').hidden).toBe(false);
    expect(document.activeElement).toBe(action(card, 'cancel'));

    asked[1]!.resolve('https://example.com/bang.pdf');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'file:bảng.pdf', 'p:']);
  });

  it('takes a card that did not go away with Remove', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const before = handle.getJSON();
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);
    asked[0]!.reject(new Error('offline'));
    await until(() => cards()[0]?.dataset['phase'] === 'failed');

    action(cards()[0]!, 'remove').click();
    expect(cards()).toEqual([]);
    expect(revoked).toEqual(['blob:preview-0']);
    expect(asked).toHaveLength(1);
    expect(handle.getJSON()).toEqual(before);
  });

  it('puts files in in their order, however their uploads finish, and selects the last', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    choose('image', [file('1.png', 'image/png'), file('2.png', 'image/png'), file('3.png', 'image/png')]);
    await until(() => asked.length === 3);
    expect(asked.map((one) => one.file.name)).toEqual(['1.png', '2.png', '3.png']);
    expect(shown()).toEqual(['p:Một', 'card:1.png', 'card:2.png', 'card:3.png', 'p:Hai']);

    asked[1]!.resolve('https://example.com/2.png');
    await until(() => cards().length === 2);
    expect(shown()).toEqual(['p:Một', 'card:1.png', 'image:https://example.com/2.png', 'card:3.png', 'p:Hai']);
    // Not the last of them: the selection stays where it was.
    expect(tiptap().state.selection).not.toBeInstanceOf(NodeSelection);

    asked[2]!.resolve('https://example.com/3.png');
    await until(() => cards().length === 1);
    asked[0]!.resolve('https://example.com/1.png');
    await until(() => cards().length === 0);

    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'image:https://example.com/1.png',
      'image:https://example.com/2.png',
      'image:https://example.com/3.png',
      'p:Hai',
    ]);
    const { selection } = tiptap().state;
    expect(selection instanceof NodeSelection && selection.node.attrs['src']).toBe('https://example.com/3.png');
  });

  it('puts pictures picked for a new image slider in one slider, in their order', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('carousel');
    choose('image', [file('1.png', 'image/png'), file('2.png', 'image/png'), file('3.png', 'image/png')]);
    await until(() => asked.length === 3);

    asked[1]!.resolve('https://example.com/2.png');
    await until(() => cards().length === 2);
    // The second started the slider; the others wait in their slides' places.
    expect(shown()).toEqual([
      'p:Một',
      'p:Hai',
      'carousel[card:1.png image:https://example.com/2.png card:3.png]',
      'p:',
    ]);

    asked[0]!.resolve('https://example.com/1.png');
    asked[2]!.resolve('https://example.com/3.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'p:Hai',
      'carousel',
      'image:https://example.com/1.png',
      'image:https://example.com/2.png',
      'image:https://example.com/3.png',
      'p:',
    ]);
  });

  it("says its words in the editor's language, at once on a change", async () => {
    const listeners = new Set<() => void>();
    let locale = 'en';
    const host: EditorHost = {
      upload,
      i18n: {
        locale: () => locale,
        subscribe: (onChange) => {
          listeners.add(onChange);

          return () => listeners.delete(onChange);
        },
      },
    };
    await mount({ host, defaultValue: TWO_LINES });
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);
    asked[0]!.reject(new Error('offline'));
    await until(() => cards()[0]?.dataset['phase'] === 'failed');
    const card = cards()[0]!;
    const words = () => [
      card.querySelector('[role="progressbar"]')?.getAttribute('aria-label'),
      card.querySelector('.zre-upload__status')?.textContent,
      ...(['cancel', 'retry', 'remove'] as const).map((name) => action(card, name).textContent),
    ];
    expect(words()).toEqual(['Uploading ảnh.png…', "Couldn't upload.", 'Cancel', 'Retry', 'Remove']);

    locale = 'vi';
    listeners.forEach((onChange) => onChange());
    await until(() => action(card, 'retry').textContent === 'Thử lại');
    expect(words()).toEqual(['Đang tải lên ảnh.png…', 'Không tải lên được.', 'Huỷ', 'Thử lại', 'Bỏ']);
  });

  it("puts nothing in once the editor can't be edited, and says so", async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const before = handle.getJSON();
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    mounted!.update({ readOnly: true });
    await until(() => !tiptap().isEditable);
    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);

    expect(handle.getJSON()).toEqual(before);
    await noticeSays("This can't be edited right now.");
    expect(revoked).toEqual(['blob:preview-0']);
  });

  it('says how far a replacement has got, in whole percent, at most every 250 ms', async () => {
    const handle = await mount({ host: { upload }, defaultValue: IMAGE_DOC });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);

    button('Replace image')!.click();
    choose('image', [file('mới.png', 'image/png')]);
    await until(() => asked.length === 1);
    expect(asked[0]!.options.kind).toBe('image');
    await until(() => notice() === 'Uploading mới.png…');

    // The clock the notice is timed by, held still: the next step comes
    // within 250 ms of the one shown, however long a busy machine takes to
    // draw that one, and waits the rest of them.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    asked[0]!.options.onProgress(0.416);
    await until(() => notice() === 'Uploading mới.png… 41%');
    asked[0]!.options.onProgress(0.5);
    await pause(PROGRESS_NOTICE_MS - 50);
    expect(notice()).toBe('Uploading mới.png… 41%');
    await until(() => notice() === 'Uploading mới.png… 50%');
    clock.mockRestore();

    asked[0]!.resolve('https://example.com/new.png');
    await until(() => notice() === '');
    expect(blocks(handle.getJSON())).toContain('image:https://example.com/new.png');
  });

  it('calls off what is on its way when the editor is taken out', async () => {
    await mount({ host: { upload }, defaultValue: IMAGE_DOC });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('mới.png', 'image/png')]);
    await until(() => asked.length === 1);
    const { signal } = asked[0]!.options;
    expect(signal.aborted).toBe(false);

    mounted!.destroy();
    mounted = null;

    expect(signal.aborted).toBe(true);
    // Rejected as the signal asked: nothing is said, and nothing breaks.
    asked[0]!.reject(new DOMException('Aborted', 'AbortError'));
    await pause(20);
  });
});
