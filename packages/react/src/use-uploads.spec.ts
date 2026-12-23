import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import {
  ascii,
  box,
  bytesOf,
  chunk,
  exifSegment,
  gpsExif,
  heic,
  indexOf,
  jpeg,
  locationIn,
  plainPicture,
  png,
  xmpSegment,
} from '@testing/picture-metadata';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { NodeSelection, TextSelection, type Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import { UploadCard } from './editor/upload-card.js';
import { cardPlace } from './editor/upload-cards.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorHandle } from './models/rich-editor-handle.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import type { UploadOptions } from './models/upload-options.model.js';
import { mountEditor } from './mount-editor.js';
import { PROGRESS_NOTICE_MS } from './upload-engine.js';

// What sends files loads as it does in the app, unless a test makes its
// next loads fail, as a dropped connection would, or holds them, as a slow
// one would, until `held` settles.
const loading = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null }));
vi.mock('./upload-engine-loader.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('./upload-engine-loader.js')>();

  return {
    loadUploadEngine: () => {
      if (loading.failures > 0) {
        loading.failures -= 1;

        return Promise.reject(new Error('offline'));
      }

      const { held } = loading;

      return held ? held.then(() => original.loadUploadEngine()) : original.loadUploadEngine();
    },
  };
});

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

const MB = 1024 * 1024;

/**
 * A file of `size` bytes: a picture with nothing in it to take out
 * (plainPicture) where its type says it is one, or its name does (a HEIC or
 * HEIF photo that came with no type); zeros for any other.
 */
const file = (name: string, type: string, size = 16): File =>
  new File([plainPicture(type || (/\.(heic|heif|hif)$/i.test(name) ? 'image/heic' : ''), size)], name, { type });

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

const CAROUSEL_DOC: JSONContent = {
  type: 'doc',
  content: [
    p('Trước'),
    { type: 'carousel', content: [{ type: 'image', attrs: { src: 'https://example.com/old.png', alt: 'Cũ' } }] },
  ],
};

/**
 * What a paste or a drop hands over: files, and text and HTML when given.
 * jsdom has no DataTransfer, so this stands in for one.
 */
function transfer(files: File[], text?: string, html?: string): DataTransfer {
  return {
    files,
    items: [],
    types: [
      ...(text === undefined ? [] : ['text/plain']),
      ...(html === undefined ? [] : ['text/html']),
      ...(files.length > 0 ? ['Files'] : []),
    ],
    getData: (type: string) => (type === 'text/plain' ? (text ?? '') : type === 'text/html' ? (html ?? '') : ''),
  } as unknown as DataTransfer;
}

/** An event of `type` on `target`, carrying `extra` (a clipboard, a drag's data, a point). */
function fire(target: Element, type: string, extra: Record<string, unknown>): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  for (const [name, value] of Object.entries(extra)) {
    Object.defineProperty(event, name, { value });
  }
  target.dispatchEvent(event);

  return event;
}

/**
 * What a drag hands to `dragover` and `drop`: as `transfer`, with the effect
 * the browser starts the drag with, which a handler may change.
 */
const dragged = (files: File[], text?: string) => Object.assign(transfer(files, text), { dropEffect: 'copy' });

/** A phone's pointer: the dock rides the keyboard, outside the editor's frame. */
function touchScreen() {
  return vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
  );
}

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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    loading.failures = 0;
    loading.held = null;
  });

  /**
   * jsdom decodes and draws no pictures: these stand in for the browser's.
   * A picture decodes to the size given for its name, once the test lets it
   * when it is `held` (the function returned does), and is encoded to
   * `encoded` bytes (1.5 MB) of the type asked. Says which pictures were
   * decoded.
   */
  const stubPictures = (sizes: Record<string, [number, number]>, held?: string, encoded = 1.5 * MB) => {
    const decoded: string[] = [];
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal('createImageBitmap', async (source: File) => {
      decoded.push(source.name);
      if (source.name === held) {
        await hold;
      }
      const [width, height] = sizes[source.name]!;

      return { width, height, close: () => undefined };
    });
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        public getContext() {
          return { fillRect: () => undefined, drawImage: () => undefined };
        }

        public convertToBlob(options: { type: string }) {
          return Promise.resolve(new Blob([new Uint8Array(encoded)], { type: options.type }));
        }
      },
    );

    return { decoded, release };
  };

  /**
   * As stubPictures, but each picture's decode waits for the test to let it
   * go (`release(name)`): says which were started, in their order.
   */
  const holdPictures = (width = 4032, height = 3024) => {
    const started: string[] = [];
    const releases = new Map<string, () => void>();
    vi.stubGlobal('createImageBitmap', async (source: File) => {
      started.push(source.name);
      await new Promise<void>((resolve) => releases.set(source.name, resolve));

      return { width, height, close: () => undefined };
    });
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        public getContext() {
          return { fillRect: () => undefined, drawImage: () => undefined };
        }

        public convertToBlob(options: { type: string }) {
          return Promise.resolve(new Blob([new Uint8Array(1.5 * MB)], { type: options.type }));
        }
      },
    );

    return { started, release: (name: string) => releases.get(name)?.() };
  };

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
  const picker = (media: (typeof MEDIA)[number]) =>
    element.querySelectorAll<HTMLInputElement>('input[type="file"]')[MEDIA.indexOf(media)]!;
  /** The files a picker's dialog hands back. */
  const choose = (media: (typeof MEDIA)[number], files: File[]) => {
    const input = picker(media);
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** The "+" sheet opened where the selection is, and its item (`image`, `carousel`…) pressed. */
  const pickFromSheet = async (item: string) => {
    // Back once a sheet that was open has gone.
    await until(() => button('Insert') !== null);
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
  /**
   * The upload asked for `name`. A picture is read before it goes, for
   * where it was taken (prepareImage), so the upload of a file that came
   * after it may be asked for first: the blocks go in in their order all
   * the same.
   */
  const askedFor = (name: string): Asked => {
    const one = asked.find((each) => each.file.name === name);
    if (!one) {
      throw new Error(`no upload asked for ${name}`);
    }

    return one;
  };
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

  it('keeps a card where it was through edits before it, and where its line was once that line is deleted', async () => {
    const handle = await mount({
      host: { upload },
      defaultValue: { type: 'doc', content: [p('Một'), p('Hai'), p('Ba')] },
    });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    // Typed before it, the selection elsewhere: the card stays after "Hai".
    tiptap().commands.insertContentAt(1, 'Đầu ');
    tiptap().commands.setTextSelection(1);
    expect(shown()).toEqual(['p:Đầu Một', 'p:Hai', 'card:ảnh.png', 'p:Ba']);

    // "Hai" deleted with the selection at the end of "Ba": the card stays
    // where "Hai" was, not where the selection is.
    tiptap().commands.setTextSelection(endOf('Ba'));
    const hai = endOf('Đầu Một') + 1;
    tiptap().commands.deleteRange({ from: hai, to: hai + 5 });
    expect(shown()).toEqual(['p:Đầu Một', 'card:ảnh.png', 'p:Ba']);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Đầu Một', 'image:https://example.com/a.png', 'p:Ba']);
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

  it('keeps a card after its line when a collaborator types in that line, which comes as the line written again whole', async () => {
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
    seedYDoc(mine, { type: 'doc', content: [p('Một'), p('Hai'), p('Ba')] });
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
    // The caret in another line.
    tiptap().commands.setTextSelection(1);
    const place = endOf('Hai');
    const steps: [from: number, to: number][] = [];
    tiptap().on('transaction', ({ transaction }) => {
      for (const step of transaction.steps) {
        if (step instanceof ReplaceStep) {
          steps.push([step.from, step.to]);
        }
      }
    });

    // They type at the end of "Hai": it comes as "Hai" written again whole, across the card's place.
    other.commands.insertContentAt(endOf('Hai', other), '!');
    await until(() => shown().includes('p:Hai!'));
    expect(steps.some(([from, to]) => from < place && to > place)).toBe(true);
    expect(shown()).toEqual(['p:Một', 'p:Hai!', 'card:ảnh.png', 'p:Ba']);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai!', 'image:https://example.com/a.png', 'p:Ba']);
    await until(() => blocks(other.getJSON()).includes('image:https://example.com/a.png'));
  });

  it('puts a picture after what was pasted over the place it waited at, once one picked with it went in', async () => {
    const handle = await mount({
      host: { upload },
      defaultValue: { type: 'doc', content: [p('Một'), p('Hai'), p('Ba')] },
    });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('a.png', 'image/png'), file('b.png', 'image/png')]);
    await until(() => asked.length === 2);
    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 1);
    // The second waits just after the first, which went in.
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/a.png', 'card:b.png', 'p:Ba']);

    // Two lines pasted over "ai", the first picture and "B": across the
    // place the second waits at, which goes with them. It stays after what
    // took that place, as it was after the first picture: not before it.
    tiptap().commands.setTextSelection({ from: endOf('Hai') - 2, to: endOf('Ba') - 1 });
    // As a paste of plain text runs (jsdom has no ClipboardEvent).
    tiptap().view.pasteText('Xin\nChào', new Event('paste') as ClipboardEvent);
    expect(shown()).toEqual(['p:Một', 'p:HXin', 'p:Chàoa', 'card:b.png']);

    asked[1]!.resolve('https://example.com/b.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:HXin', 'p:Chàoa', 'image:https://example.com/b.png', 'p:']);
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

  it('drops what an upload called off resolves to all the same', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const before = handle.getJSON();
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);

    action(cards()[0]!, 'cancel').click();
    // A host that does not listen to the signal: its upload goes through.
    asked[0]!.resolve('https://example.com/a.png');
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

  it('leaves the selection where someone typed on while a picture pasted there uploaded: the sentence stays whole', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('chụp.png', 'image/png')]) });
    await until(() => asked.length === 1);

    tiptap().commands.insertContent(' ba bốn');
    asked[0]!.resolve('https://example.com/chup.png');
    await until(() => cards().length === 0);
    expect(tiptap().state.selection).toBeInstanceOf(TextSelection);
    expect(tiptap().state.selection.from).toBe(endOf('Hai ba bốn'));
    tiptap().commands.insertContent(' năm');

    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai ba bốn năm', 'image:https://example.com/chup.png', 'p:']);
  });

  it('leaves the selection in the line someone went to and typed in while a picture uploaded', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('chụp.png', 'image/png')]) });
    await until(() => asked.length === 1);

    tiptap().commands.setTextSelection(endOf('Một'));
    tiptap().commands.insertContent(' và');
    asked[0]!.resolve('https://example.com/chup.png');
    await until(() => cards().length === 0);
    expect(tiptap().state.selection).toBeInstanceOf(TextSelection);
    expect(tiptap().state.selection.from).toBe(endOf('Một và'));
    tiptap().commands.insertContent(' nữa');

    expect(blocks(handle.getJSON())).toEqual(['p:Một và nữa', 'p:Hai', 'image:https://example.com/chup.png', 'p:']);
  });

  it('takes the selection pictures came with as they came, not once what sends them has loaded', async () => {
    let loaded: () => void = () => undefined;
    loading.held = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('chụp.png', 'image/png')]) });

    // Typed on while what sends files loads, the first time one goes: no upload asked for yet.
    tiptap().commands.insertContent(' ba');
    await pause(20);
    expect(asked).toEqual([]);
    loaded();
    await until(() => asked.length === 1);
    asked[0]!.resolve('https://example.com/chup.png');
    await until(() => cards().length === 0);

    expect(tiptap().state.selection).toBeInstanceOf(TextSelection);
    expect(tiptap().state.selection.from).toBe(endOf('Hai ba'));
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai ba', 'image:https://example.com/chup.png', 'p:']);
  });

  it('selects the last of the pictures dropped before the selection, left as they came while their blocks moved it', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const { view } = tiptap();
    // jsdom lays nothing out: the point dropped at is in "Một", the selection at the end of "Hai".
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(view.dom, 'drop', {
      dataTransfer: transfer([file('1.png', 'image/png'), file('2.png', 'image/png')]),
      clientX: 10,
      clientY: 10,
    });
    await until(() => asked.length === 2);

    askedFor('1.png').resolve('https://example.com/1.png');
    await until(() => cards().length === 1);
    // Not the last: the selection stays at the end of "Hai", one block further on.
    expect(tiptap().state.selection.from).toBe(endOf('Hai'));
    askedFor('2.png').resolve('https://example.com/2.png');
    await until(() => cards().length === 0);

    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'image:https://example.com/1.png',
      'image:https://example.com/2.png',
      'p:Hai',
    ]);
    const { selection } = tiptap().state;
    expect(selection instanceof NodeSelection && selection.node.attrs['src']).toBe('https://example.com/2.png');
  });

  it('leaves the focus in a field of the page that took it while the picture uploaded, and scrolls nothing', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    // A field of the page's own, outside the editor.
    const field = document.body.appendChild(document.createElement('input'));
    onTestFinished(() => field.remove());
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);
    // The sheet's pick gives the text its focus back in an animation frame,
    // which under load can come after the field took it, so the field takes
    // it only once the text has it.
    await until(() => tiptap().view.hasFocus());

    // Someone goes to the field while it uploads, and leaves the editor's selection as it was: the
    // picture, the last of those that came, is still selected once it is in.
    field.focus();
    const transactions: Transaction[] = [];
    tiptap().on('transaction', ({ transaction }) => transactions.push(transaction));
    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    // Past the frame in which the editor would take the focus back.
    await pause(50);

    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/a.png', 'p:']);
    const { selection } = tiptap().state;
    expect(selection instanceof NodeSelection && selection.node.attrs['src']).toBe('https://example.com/a.png');
    expect(document.activeElement).toBe(field);
    // The step that put it in, and every one after it, scrolled nothing.
    expect(transactions.filter((one) => one.docChanged)).toHaveLength(1);
    expect(transactions.filter((one) => one.scrolledIntoView)).toEqual([]);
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

  it('names each file under the editor as it goes in or fails, after the refusals of those that came with it', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('1.png', 'image/png'), file('b.pdf', 'application/pdf'), file('2.png', 'image/png')]);
    await until(() => asked.length === 2);
    await noticeSays("b.pdf can't be added: this type of file isn't accepted.");

    // A card says nothing out loud itself; its buttons are described by its file's name.
    const [first] = cards();
    const name = first!.querySelector('.zre-upload__name')!;
    expect(name.textContent).toBe('1.png');
    expect(first!.querySelector('.zre-upload__status')!.hasAttribute('aria-live')).toBe(false);
    expect(Array.from(first!.querySelectorAll('button'), (one) => one.getAttribute('aria-describedby'))).toEqual([
      name.id,
      name.id,
      name.id,
    ]);

    asked[1]!.resolve('https://example.com/2.png');
    await until(() => notice().endsWith('2.png is in.'));
    expect(notice()).toBe("b.pdf can't be added: this type of file isn't accepted. 2.png is in.");
    asked[0]!.reject(new Error('offline'));
    await until(() => notice().endsWith('Try again.'));
    expect(notice()).toBe("b.pdf can't be added: this type of file isn't accepted. Could not upload 1.png. Try again.");
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/2.png', 'p:']);
  });

  it('says so, naming the file, when the editor no longer takes the block it uploaded', async () => {
    let ceiling = 2;
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, schemaCeiling: () => ceiling });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('carousel');
    choose('image', [file('1.png', 'image/png')]);
    await until(() => asked.length === 1);

    // An image slider is newer than what the editor may write by the time it is in.
    ceiling = 1;
    asked[0]!.resolve('https://example.com/1.png');
    await until(() => cards().length === 0);

    await noticeSays("1.png couldn't be put in here.");
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai']);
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

  it('takes no file pasted or dropped, and shows no place for one, while the editor is read-only', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, readOnly: true });
    const before = handle.getJSON();
    const { view } = tiptap();
    const root = element.querySelector('.zre')!;
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });

    fire(view.dom, 'dragenter', { dataTransfer: { types: ['Files'] } });
    await pause(20);
    expect(root.classList.contains('zre--drop')).toBe(false);
    fire(view.dom, 'drop', {
      dataTransfer: transfer([file('bảng.pdf', 'application/pdf', 300)]),
      clientX: 10,
      clientY: 10,
    });
    fire(view.dom, 'paste', { clipboardData: transfer([file('chụp.png', 'image/png')]) });
    await pause(20);

    expect(asked).toEqual([]);
    expect(cards()).toEqual([]);
    expect(handle.getJSON()).toEqual(before);
  });

  it('offers no file to pick from "+" without an upload service, nor says how large one may be', async () => {
    await mount({ defaultValue: TWO_LINES });
    await until(() => button('Insert') !== null);
    button('Insert')!.click();
    const sheet = () => document.querySelector<HTMLElement>('.zre-sheet');
    await until(() => sheet()?.querySelector('[data-item="table"]') != null);

    const offered = Array.from(sheet()!.querySelectorAll<HTMLElement>('[data-item]'), (item) => item.dataset['item']);
    expect(offered.filter((item) => ['image', 'video', 'file', 'carousel'].includes(item ?? ''))).toEqual([]);
    expect(sheet()!.textContent).not.toContain('Files up to');
  });

  it('offers no file to pick from "/" without an upload service', async () => {
    await mount({ profile: 'note', defaultValue: { type: 'doc', content: [p('Một'), { type: 'paragraph' }] } });
    const { view } = tiptap();
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    view.dispatch(view.state.tr.insertText('/'));
    const names = () =>
      Array.from(document.querySelectorAll('[role="option"] .zre-suggest__name'), (name) => name.textContent ?? '');
    await until(() => names().includes('Table'));

    expect(names().filter((name) => ['Image', 'Video', 'File', 'Image slider'].includes(name))).toEqual([]);
  });

  it('leaves files pasted, dropped or dragged over it to the page without an upload service', async () => {
    const handle = await mount({ defaultValue: TWO_LINES });
    const before = handle.getJSON();
    const { view } = tiptap();
    const root = element.querySelector('.zre')!;
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });

    fire(view.dom, 'dragenter', { dataTransfer: { types: ['Files'] } });
    await pause(20);
    expect(root.classList.contains('zre--drop')).toBe(false);
    const dropped = fire(view.dom, 'drop', {
      dataTransfer: transfer([file('bảng.pdf', 'application/pdf', 300)]),
      clientX: 10,
      clientY: 10,
    });
    const pasted = fire(view.dom, 'paste', { clipboardData: transfer([file('chụp.png', 'image/png')]) });
    // The browser's own way with them, as on any page.
    expect([dropped.defaultPrevented, pasted.defaultPrevented]).toEqual([false, false]);
    await pause(80);

    expect(cards()).toEqual([]);
    expect(handle.getJSON()).toEqual(before);
  });

  it('offers no Replace, and no picture to add to an image slider or change in it, without an upload service', async () => {
    await mount({
      defaultValue: {
        type: 'doc',
        content: [...IMAGE_DOC.content!, p('Trước'), CAROUSEL_DOC.content![1]!],
      },
    });
    const shown = (name: string) =>
      Array.from(element.querySelectorAll<HTMLButtonElement>('button')).filter(
        (each) => !each.closest('[hidden]') && (each.getAttribute('aria-label') ?? each.textContent) === name,
      );

    tiptap().commands.setNodeSelection(0);
    await until(() => button('Delete image') !== null);
    expect(button('Replace image')).toBeNull();

    // A slide: neither the slider's row in the dock nor its bar offers one.
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Delete image slider') !== null);
    expect([shown('Add picture slide'), shown('Change picture')]).toEqual([[], []]);
    expect(shown('Delete picture')).toHaveLength(2);
  });

  it('opens no picker once the upload service has gone, and takes no file picked as it went', async () => {
    const host: EditorHost = { upload };
    const handle = await mount({ host, defaultValue: { type: 'doc', content: [...IMAGE_DOC.content!, p('Một')] } });
    const before = handle.getJSON();
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click');

    // Pickers open as it went: what is picked is neither sent nor put in,
    // as a replacement or as an insert.
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    delete host.upload;
    choose('image', [file('mới.png', 'image/png')]);
    await pause(20);
    host.upload = upload;
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    delete host.upload;
    choose('image', [file('ảnh.png', 'image/png')]);
    await pause(20);
    expect(opened).toHaveBeenCalledTimes(2);
    expect([asked, cards(), notice()]).toEqual([[], [], '']);
    expect(handle.getJSON()).toEqual(before);

    // A "+" sheet drawn while there was one: its Image opens nothing now.
    host.upload = upload;
    await until(() => button('Insert') !== null);
    button('Insert')!.click();
    const image = () => document.querySelector<HTMLButtonElement>('.zre-sheet [data-item="image"]');
    await until(() => image() !== null);
    delete host.upload;
    image()!.click();
    expect(opened).toHaveBeenCalledTimes(2);
  });

  it('sends nothing on Retry once the upload service has gone', async () => {
    const host: EditorHost = { upload };
    await mount({ host, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('file');
    choose('file', [file('bảng.pdf', 'application/pdf', 300)]);
    await until(() => asked.length === 1);
    asked[0]!.reject(new Error('offline'));
    await until(() => cards()[0]?.dataset['phase'] === 'failed');

    delete host.upload;
    action(cards()[0]!, 'retry').click();
    expect(cards()[0]!.dataset['phase']).toBe('failed');
    await pause(20);
    expect([asked.length, cards()[0]!.dataset['phase']]).toEqual([1, 'failed']);
  });

  it('follows an image slider no more once no picker opens for its new pictures', async () => {
    const host: EditorHost = { upload };
    await mount({ host, defaultValue: CAROUSEL_DOC });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    const add = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Add picture slide"]');
    await until(() => add() !== null);
    const followed = vi.spyOn(tiptap(), 'on');
    const unfollowed = vi.spyOn(tiptap(), 'off');
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click');

    // The keyboard's row, drawn while there was an upload service.
    delete host.upload;
    add()!.click();

    const tracking = followed.mock.calls.find(([event]) => event === 'transaction')?.[1];
    expect(tracking).toBeDefined();
    expect(unfollowed).toHaveBeenCalledWith('transaction', tracking);
    expect(opened).not.toHaveBeenCalled();
  });

  it('puts a picture in place of the "/image" typed for it, if that is still there', async () => {
    const handle = await mount({
      host: { upload },
      profile: 'note',
      defaultValue: { type: 'doc', content: [p('Một'), p('Hai'), { type: 'paragraph' }] },
    });
    const { view } = tiptap();
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    view.dispatch(view.state.tr.insertText('/image'));
    await until(() => document.querySelector('[role="option"]') !== null);
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => asked.length === 1);
    // Typed above it meanwhile: "/image" is still there as typed, and goes.
    tiptap().commands.insertContentAt(1, 'Đầu ');
    expect(shown()).toEqual(['p:Đầu Một', 'p:Hai', 'p:/image', 'card:ảnh.png']);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Đầu Một', 'p:Hai', 'image:https://example.com/a.png', 'p:']);
  });

  it('names each file it refuses, by type or by size, and puts the others in', async () => {
    const host: EditorHost = { upload, acceptedFileTypes: () => ['application/pdf', '.txt'], maxFileSize: () => 2048 };
    const handle = await mount({ host, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('file');
    choose('file', [
      file('a.pdf', 'application/pdf', 300),
      file('b.exe', 'application/x-msdownload', 300),
      file('c.txt', '', 300),
      file('d.pdf', 'application/pdf', 5000),
    ]);
    await until(() => asked.length === 2);

    await noticeSays("b.exe can't be added: this type of file isn't accepted. d.pdf is larger than 2 KB.");
    expect(asked.map((one) => [one.file.name, one.options.kind])).toEqual([
      ['a.pdf', 'file'],
      ['c.txt', 'file'],
    ]);
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'card:a.pdf', 'card:c.txt']);
    asked.forEach((one, index) => one.resolve(`https://example.com/${index}`));
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'file:a.pdf', 'file:c.txt', 'p:']);
  });

  it('measures a picture once it was made smaller, and says Preparing… meanwhile', async () => {
    const pictures = stubPictures({ 'ảnh.heic': [4032, 3024], 'chụp.png': [1200, 800] }, 'ảnh.heic');
    const handle = await mount({ host: { upload, maxFileSize: () => 2 * MB }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [
      file('ảnh.heic', 'image/heic', 12 * MB),
      file('quay.gif', 'image/gif', 3 * MB),
      file('chụp.png', 'image/png', 3 * MB),
    ]);

    // The GIF, never made smaller, is measured at once; the screenshot,
    // which needed nothing, once that was known: both named.
    await until(() => notice() === 'quay.gif is larger than 2.0 MB. chụp.png is larger than 2.0 MB.');
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'card:ảnh.heic']);
    expect(cards()[0]!.querySelector('.zre-upload__status')?.textContent).toBe('Preparing…');
    expect(asked).toEqual([]);

    // 12 MB made 1.5 MB goes under the 2 MB limit, as a JPEG.
    pictures.release();
    await until(() => asked.length === 1);
    expect([asked[0]!.file.name, asked[0]!.file.type, asked[0]!.file.size]).toEqual([
      'ảnh.jpg',
      'image/jpeg',
      1.5 * MB,
    ]);
    expect(cards()[0]!.querySelector('.zre-upload__status')?.textContent).toBe('');
    expect(pictures.decoded).toEqual(['ảnh.heic', 'chụp.png']);

    asked[0]!.resolve('https://example.com/anh.jpg');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/anh.jpg', 'p:']);
  });

  it('makes two pictures ready at a time, in their order, the others waiting their turn as Preparing…', async () => {
    const pictures = holdPictures();
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose(
      'image',
      ['1', '2', '3', '4'].map((name) => file(`${name}.jpg`, 'image/jpeg', 3 * MB)),
    );
    await until(() => pictures.started.length === 2);
    await pause(20);
    expect(pictures.started).toEqual(['1.jpg', '2.jpg']);
    expect(cards().map((card) => card.querySelector('.zre-upload__status')?.textContent)).toEqual(
      new Array<string>(4).fill('Preparing…'),
    );

    // One done, it goes up, and the next takes its turn; the rest in order.
    pictures.release('2.jpg');
    await until(() => asked.length === 1 && pictures.started.length === 3);
    expect([asked[0]!.file.name, pictures.started[2]]).toEqual(['2.jpg', '3.jpg']);
    // One picked meanwhile waits its turn too, two being made ready still.
    await pickFromSheet('image');
    choose('image', [file('5.jpg', 'image/jpeg', 3 * MB)]);
    await until(() => cards().length === 5);
    await pause(20);
    expect(pictures.started).toEqual(['1.jpg', '2.jpg', '3.jpg']);
    for (const name of ['1.jpg', '3.jpg']) {
      pictures.release(name);
    }
    await until(() => pictures.started.length === 5);
    for (const name of ['4.jpg', '5.jpg']) {
      pictures.release(name);
    }
    await until(() => asked.length === 5);
    expect(asked.map(({ file: sent }) => sent.name)).toEqual(['2.jpg', '1.jpg', '3.jpg', '4.jpg', '5.jpg']);
    for (const one of asked) {
      one.resolve(`https://example.com/${one.file.name}`);
    }
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'p:Hai',
      ...['1', '2', '3', '4', '5'].map((name) => `image:https://example.com/${name}.jpg`),
      'p:',
    ]);
  });

  it('never makes ready, or uploads, a picture called off while it is made ready or waits its turn', async () => {
    const pictures = holdPictures();
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    await pickFromSheet('image');
    choose(
      'image',
      ['1', '2', '3'].map((name) => file(`${name}.jpg`, 'image/jpeg', 3 * MB)),
    );
    await until(() => pictures.started.length === 2);

    // The third, waiting its turn, and the first, made ready: both called off.
    action(cards()[2]!, 'cancel').click();
    action(cards()[0]!, 'cancel').click();
    pictures.release('1.jpg');
    pictures.release('2.jpg');
    await until(() => asked.length === 1);
    await pause(20);

    expect(asked.map(({ file: sent }) => sent.name)).toEqual(['2.jpg']);
    expect(pictures.started).toEqual(['1.jpg', '2.jpg']);
  });

  it('uploads nothing once the editor is taken out while a picture, or one that replaces another, is made ready', async () => {
    const pictures = holdPictures();
    await mount({ host: { upload }, defaultValue: { type: 'doc', content: [...IMAGE_DOC.content!, p('Một')] } });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('mới.jpg', 'image/jpeg', 3 * MB)]);
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.jpg', 'image/jpeg', 3 * MB)]);
    await until(() => pictures.started.length === 2);

    mounted!.destroy();
    mounted = null;
    pictures.release('mới.jpg');
    pictures.release('ảnh.jpg');
    await pause(50);

    expect(asked).toEqual([]);
  });

  it('refuses at once a picture larger than ten times the limit, or 64 MB, never reading it', async () => {
    const pictures = stubPictures({ 'lớn.jpg': [9000, 6000], 'vừa.jpg': [9000, 6000] });
    // As large as they say, with few bytes in them: never read, they need no more.
    const sized = (name: string, size: number) => {
      const one = file(name, 'image/jpeg', 1 * MB);
      Object.defineProperty(one, 'size', { value: size });

      return one;
    };
    let limit = 10 * MB;
    await mount({ host: { upload, maxFileSize: () => limit }, defaultValue: TWO_LINES });
    await pickFromSheet('image');
    choose('image', [sized('lớn.jpg', 101 * MB), sized('vừa.jpg', 99 * MB)]);

    await until(() => asked.length === 1);
    await noticeSays('lớn.jpg is larger than 10.0 MB.');
    expect(pictures.decoded).toEqual(['vừa.jpg']);
    expect([asked[0]!.file.name, asked[0]!.file.size]).toEqual(['vừa.jpg', 1.5 * MB]);

    // Under a limit of 2 MB, the ceiling is 64 MB.
    limit = 2 * MB;
    await pickFromSheet('image');
    choose('image', [sized('lớn.jpg', 65 * MB), sized('vừa.jpg', 63 * MB)]);
    await until(() => asked.length === 2);
    await noticeSays('lớn.jpg is larger than 2.0 MB.');
    expect(pictures.decoded).toEqual(['vừa.jpg', 'vừa.jpg']);
  });

  it('sends a picture as it is with no image policy, and measures it as it is', async () => {
    const pictures = stubPictures({ 'ảnh.jpg': [4032, 3024], 'nhỏ.jpg': [1600, 1200] });
    const small = file('nhỏ.jpg', 'image/jpeg', 1 * MB);
    await mount({ host: { upload, maxFileSize: () => 2 * MB, imagePolicy: false }, defaultValue: TWO_LINES });
    await pickFromSheet('image');
    choose('image', [file('ảnh.jpg', 'image/jpeg', 12 * MB), small]);

    await until(() => asked.length === 1);
    expect(asked[0]!.file).toBe(small);
    await noticeSays('ảnh.jpg is larger than 2.0 MB.');
    expect(pictures.decoded).toEqual([]);
  });

  it('sends a HEIC photo that came with no type, and that the browser cannot read, with the type its name gives', async () => {
    // A browser that reads no HEIC: the photo goes as it was picked.
    vi.stubGlobal('createImageBitmap', () =>
      Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')),
    );
    const handle = await mount({
      host: { upload },
      defaultValue: { type: 'doc', content: [...IMAGE_DOC.content!, p('Một')] },
    });
    tiptap().commands.setTextSelection(endOf('Một'));

    // Pasted, as some systems hand a photo over: with no type at all; and a HEIF photo as some cameras name it.
    fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('IMG_0002.HEIC', '', 3 * MB), file('DSCF0004.HIF', '', 3 * MB)]),
    });
    await until(() => asked.length === 2);
    expect(asked.map(({ options, file: sent }) => [options.kind, sent.name, sent.type, sent.size])).toEqual([
      ['image', 'IMG_0002.HEIC', 'image/heic', 3 * MB],
      ['image', 'DSCF0004.HIF', 'image/heif', 3 * MB],
    ]);
    asked[0]!.resolve('https://example.com/2.heic');
    asked[1]!.resolve('https://example.com/4.hif');
    await until(() => cards().length === 0);

    // In place of a picture, the same.
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('IMG_0003.heif', '', 3 * MB)]);
    await until(() => asked.length === 3);
    expect([asked[2]!.file.name, asked[2]!.file.type]).toEqual(['IMG_0003.heif', 'image/heif']);
    asked[2]!.resolve('https://example.com/3.heif');
    // Named under the editor once it is in.
    await until(() => notice() === 'IMG_0003.heif is in.');

    expect(blocks(handle.getJSON())).toEqual([
      'image:https://example.com/3.heif',
      'p:Một',
      'image:https://example.com/2.heic',
      'image:https://example.com/4.hif',
      'p:',
    ]);
  });

  it('sends a picture with nothing of where it was taken, though it needed no making smaller', async () => {
    const pictures = stubPictures({});
    const photo = new File([Uint8Array.from(jpeg([exifSegment(gpsExif('II'))], { entropy: 8 * 1024 }))], 'nhỏ.jpg', {
      type: 'image/jpeg',
    });
    expect(locationIn(await bytesOf(photo))).toEqual(
      expect.arrayContaining(['the GPS tag, low byte first', 'the latitude (II)', 'the longitude (II)']),
    );
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([photo]) });
    await until(() => asked.length === 1);

    // The same picture, in place, never decoded: under 100 KB, it needed no scaling.
    const sent = asked[0]!.file;
    expect([sent.name, sent.type, sent.size]).toEqual(['nhỏ.jpg', 'image/jpeg', photo.size]);
    expect(locationIn(await bytesOf(sent))).toEqual([]);
    expect(pictures.decoded).toEqual([]);
    asked[0]!.resolve('https://example.com/nho.jpg');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/nho.jpg', 'p:']);
  });

  /** The phases each card was given (UploadCard.setPhase), by its file's name. */
  const phasesOf = (phases: { mock: { calls: unknown[][]; contexts: unknown[] } }, name: string): unknown[] =>
    phases.mock.calls.flatMap(([phase], index) =>
      (phases.mock.contexts[index] as UploadCard).dom.querySelector('.zre-upload__name')?.textContent === name
        ? [phase]
        : [],
    );

  it('cleans a picture picked as a file, never making it smaller, its block saying the size of what went', async () => {
    const pictures = stubPictures({ 'ảnh-gốc.jpg': [8000, 6000] });
    const phases = vi.spyOn(UploadCard.prototype, 'setPhase');
    const photo = new File(
      [Uint8Array.from(jpeg([exifSegment(gpsExif('II')), xmpSegment()], { entropy: 0.25 * MB }))],
      'ảnh-gốc.jpg',
      { type: 'image/jpeg' },
    );
    const pdf = new File([Uint8Array.from(ascii('%PDF-1.7 Exif GPS'))], 'bảng.pdf', { type: 'application/pdf' });
    // A video, in the container a HEIF picture has too: no picture by its brands.
    const video = new File(
      [Uint8Array.from([...box('ftyp', [...ascii('isom'), 0, 0, 2, 0, ...ascii('isommp41')]), ...box('moov', [])])],
      'phim.mp4',
      { type: 'video/mp4' },
    );
    expect(locationIn(await bytesOf(photo))).toEqual(
      expect.arrayContaining(['the GPS tag, low byte first', 'the latitude (II)', 'exif:GPS']),
    );
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('file');
    choose('file', [photo, pdf, video]);
    await until(() => asked.length === 3);

    // The photo in place, as a file: its location and its XMP left behind,
    // never decoded, nor made smaller. The others as they were picked: the
    // video, looked at first, has nothing to take out, and the PDF is never
    // said to be prepared.
    const sent = askedFor('ảnh-gốc.jpg').file;
    expect([askedFor('ảnh-gốc.jpg').options.kind, sent.name, sent.type, sent.size]).toEqual([
      'file',
      'ảnh-gốc.jpg',
      'image/jpeg',
      photo.size - xmpSegment().length,
    ]);
    expect(locationIn(await bytesOf(sent))).toEqual([]);
    expect(pictures.decoded).toEqual([]);
    expect(askedFor('bảng.pdf').file).toBe(pdf);
    expect(askedFor('phim.mp4').file).toBe(video);
    expect([phasesOf(phases, 'ảnh-gốc.jpg'), phasesOf(phases, 'bảng.pdf'), phasesOf(phases, 'phim.mp4')]).toEqual([
      ['preparing', 'uploading'],
      ['uploading'],
      ['preparing', 'uploading'],
    ]);

    askedFor('ảnh-gốc.jpg').resolve('https://example.com/anh-goc.jpg');
    askedFor('bảng.pdf').resolve('https://example.com/bang.pdf');
    askedFor('phim.mp4').resolve('https://example.com/phim.mp4');
    await until(() => cards().length === 0);
    // Its block says the size of the file that went.
    expect(
      handle
        .getJSON()
        .content?.slice(2, 5)
        .map((block) => block.attrs),
    ).toEqual([
      expect.objectContaining({ name: 'ảnh-gốc.jpg', size: sent.size, format: 'jpg' }),
      expect.objectContaining({ name: 'bảng.pdf', size: pdf.size, format: 'pdf' }),
      expect.objectContaining({ name: 'phim.mp4', size: video.size, format: 'mp4' }),
    ]);

    // With the policy off, it goes as it was picked, location and all.
    mounted!.update({ host: { upload, imagePolicy: false } });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('file');
    choose('file', [photo]);
    await until(() => asked.length === 4);
    expect(asked[3]!.file).toBe(photo);
  });

  it('sends a picture picked as a file as it was picked with the policy off, never reading it first', async () => {
    const photo = new File(
      [Uint8Array.from(jpeg([exifSegment(gpsExif('II')), xmpSegment()], { entropy: 0.25 * MB }))],
      'ảnh-gốc.jpg',
      { type: 'image/jpeg' },
    );
    await mount({ host: { upload, imagePolicy: false }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    const reads = vi.spyOn(Blob.prototype, 'slice');
    await pickFromSheet('file');
    choose('file', [photo]);
    await until(() => asked.length === 1);

    // Where it was taken included, as the policy off has it: the file itself,
    // its bytes never looked at for the picture they may hold.
    expect(asked[0]!.options.kind).toBe('file');
    expect(asked[0]!.file).toBe(photo);
    expect(reads.mock.contexts).not.toContain(photo);
  });

  it('cleans a picture with no type pasted or dropped, by its bytes, and a ".HIF" photo picked from "/" File', async () => {
    const pictures = stubPictures({});
    const pasted = new File([Uint8Array.from(jpeg([exifSegment(gpsExif('II'))], { entropy: 300 * 1024 }))], 'chụp', {
      type: '',
    });
    const dropped = new File([Uint8Array.from(png([chunk('eXIf', gpsExif('MM'))]))], 'màn-hình', { type: '' });
    const picked = new File([Uint8Array.from(heic(gpsExif('MM')))], 'DSCF0005.HIF', { type: '' });
    for (const one of [pasted, dropped, picked]) {
      expect(locationIn(await bytesOf(one)), one.name).not.toEqual([]);
    }
    const handle = await mount({
      host: { upload },
      profile: 'note',
      defaultValue: { type: 'doc', content: [p('Một'), p('Hai'), { type: 'paragraph' }] },
    });
    const { view } = tiptap();
    // jsdom lays nothing out: the point dropped at is in "Một".
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(view.dom, 'paste', { clipboardData: transfer([pasted]) });
    await until(() => asked.length === 1);
    fire(view.dom, 'drop', { dataTransfer: transfer([dropped]), clientX: 10, clientY: 10 });
    await until(() => asked.length === 2);
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    view.dispatch(view.state.tr.insertText('/file'));
    await until(() => document.querySelector('[role="option"]') !== null);
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    choose('file', [picked]);
    await until(() => asked.length === 3);

    // Each as a file, as it came, under its own name, without where it was taken.
    expect(asked.map(({ options, file: sent }) => [options.kind, sent.name, sent.type])).toEqual([
      ['file', 'chụp', ''],
      ['file', 'màn-hình', ''],
      ['file', 'DSCF0005.HIF', 'image/heif'],
    ]);
    for (const { file: sent } of asked) {
      expect(locationIn(await bytesOf(sent)), sent.name).toEqual([]);
    }
    expect(pictures.decoded).toEqual([]);
    asked.forEach((each, index) => each.resolve(`https://example.com/${index}`));
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'file:màn-hình',
      'p:Hai',
      'file:chụp',
      'file:DSCF0005.HIF',
      'p:',
    ]);
  });

  it('cleans a picture that replaces a file, keeping the file when its location could not be taken out', async () => {
    // A browser that reads no HEIC: a photo whose location could not be taken out cannot be encoded again either.
    vi.stubGlobal('createImageBitmap', () =>
      Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')),
    );
    const unreadable = new File([Uint8Array.from(heic(gpsExif('MM'), { method: 2, size: 300 * 1024 }))], 'lạ.heic', {
      type: 'image/heic',
    });
    // Typed as any file, as a platform that does not know a file's type gives it: told by its bytes.
    const photo = new File(
      [Uint8Array.from(jpeg([exifSegment(gpsExif('MM')), xmpSegment()], { entropy: 300 * 1024 }))],
      'mới.jpg',
      { type: 'application/octet-stream' },
    );
    const old = { src: 'https://example.com/old.pdf', name: 'cũ.pdf', size: 300, format: 'pdf' };
    const handle = await mount({
      host: { upload },
      defaultValue: { type: 'doc', content: [{ type: 'file', attrs: old }] },
    });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace file') !== null);

    button('Replace file')!.click();
    choose('file', [unreadable]);
    await until(() => notice() !== '' && !notice().startsWith('Uploading'));
    expect(notice()).toBe("lạ.heic can't be added: the location saved in it couldn't be removed.");
    expect(asked).toEqual([]);
    expect(handle.getJSON().content?.[0]?.attrs).toEqual(expect.objectContaining(old));

    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace file') !== null);
    button('Replace file')!.click();
    choose('file', [photo]);
    await until(() => asked.length === 1);
    const sent = asked[0]!.file;
    expect([asked[0]!.options.kind, sent.name, sent.size]).toEqual([
      'file',
      'mới.jpg',
      photo.size - xmpSegment().length,
    ]);
    expect(locationIn(await bytesOf(sent))).toEqual([]);
    asked[0]!.resolve('https://example.com/moi.jpg');
    await until(() => notice() === 'mới.jpg is in.');
    // The block says the size of the file that went.
    expect(handle.getJSON().content?.[0]?.attrs).toEqual(
      expect.objectContaining({ src: 'https://example.com/moi.jpg', name: 'mới.jpg', size: sent.size, format: 'jpg' }),
    );
  });

  it('refuses a picture whose location could not be taken out, naming it, and puts the others in', async () => {
    // A browser that reads no HEIC: the photo cannot be encoded again either.
    vi.stubGlobal('createImageBitmap', () =>
      Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')),
    );
    // Its Exif item is stored in a way the editor does not read (the third
    // of iloc's construction methods): where it was taken could be anywhere
    // in it.
    const unreadable = new File([Uint8Array.from(heic(gpsExif('MM'), { method: 2, size: 300 * 1024 }))], 'lạ.heic', {
      type: 'image/heic',
    });
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [unreadable, file('ảnh.png', 'image/png')]);

    await until(() => asked.length === 1 && cards().length === 1);
    await noticeSays("lạ.heic can't be added: the location saved in it couldn't be removed.");
    expect(asked[0]!.file.name).toBe('ảnh.png');
    asked[0]!.resolve('https://example.com/anh.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai', 'image:https://example.com/anh.png', 'p:']);

    // Unless the host says such a picture may go as it was: then it does.
    mounted!.update({ host: { upload, imagePolicy: { unreadable: 'send' } } });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [unreadable]);
    await until(() => asked.length === 2);
    expect(asked[1]!.file).toBe(unreadable);
  });

  it('sends a video without where it was filmed, picked as one or as a file, but as it was with the policy off', async () => {
    const place = box('udta', box('\xa9xyz', ascii('+10.7769+106.7009/')));
    const film = Uint8Array.from([
      ...box('ftyp', [...ascii('isom'), 0, 0, 2, 0, ...ascii('isommp42')]),
      ...box('mdat', [1, 2, 3]),
      ...box('moov', [...box('mvhd', new Array<number>(100).fill(0)), ...place]),
    ]);
    const says = async (file: File) => indexOf(await bytesOf(file), ascii('106.7009')) !== -1;
    const video = (name: string) => new File([film], name, { type: 'video/mp4' });
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    await pickFromSheet('video');
    choose('video', [video('đi-chơi.mp4')]);
    await until(() => asked.length === 1);
    await pickFromSheet('file');
    choose('file', [video('gốc.mp4')]);
    await until(() => asked.length === 2);
    for (const name of ['đi-chơi.mp4', 'gốc.mp4']) {
      const { file, options } = askedFor(name);
      expect([name, options.kind, file.size, await says(file)]).toEqual([
        name,
        name === 'gốc.mp4' ? 'file' : 'video',
        film.length,
        false,
      ]);
    }

    mounted!.update({ host: { upload, imagePolicy: false } });
    const asIs = video('nguyên.mp4');
    await pickFromSheet('video');
    choose('video', [asIs]);
    await until(() => asked.length === 3);
    expect(askedFor('nguyên.mp4').file).toBe(asIs);
    expect(await says(asIs)).toBe(true);
  });

  it('tells a picture by its bytes: a JPEG that came as a GIF or an SVG goes without where it was taken', async () => {
    const photo = Uint8Array.from(jpeg([exifSegment(gpsExif('II'))]));
    const pictures = [
      new File([photo], 'ảnh.gif', { type: 'image/gif' }),
      new File([photo], 'ảnh.svg', { type: 'image/svg+xml' }),
    ];
    expect(locationIn(photo)).not.toEqual([]);
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    await pickFromSheet('image');
    choose('image', pictures);
    await until(() => asked.length === 2);

    for (const name of ['ảnh.gif', 'ảnh.svg']) {
      expect(locationIn(await bytesOf(askedFor(name).file)), name).toEqual([]);
    }
  });

  it('sends a GIF named as a JPEG as it is, told by its bytes, so that it still moves', async () => {
    stubPictures({ 'động.jpg': [4032, 3024] });
    // Larger than a photo made smaller here weighs (1.5 MB): made into one, it would go so.
    const bytes = new Uint8Array(2 * MB);
    bytes.set(ascii('GIF89a'));
    const animation = new File([bytes], 'động.jpg', { type: 'image/jpeg' });
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    await pickFromSheet('image');
    choose('image', [animation]);
    await until(() => asked.length === 1);

    expect(asked[0]!.file).toBe(animation);
  });

  it('measures a GIF named as a JPEG as it is, and refuses one over the limit, never sending it', async () => {
    // A browser that makes a photo smaller, to 0.5 MB here: as a JPEG, 2 MB
    // was only checked against the ceiling at once, but a GIF goes as it is.
    const pictures = stubPictures({ 'động.jpg': [4032, 3024] }, undefined, 0.5 * MB);
    const bytes = new Uint8Array(2 * MB);
    bytes.set(ascii('GIF89a'));
    const handle = await mount({ host: { upload, maxFileSize: () => 1 * MB }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    await pickFromSheet('image');
    choose('image', [new File([bytes], 'động.jpg', { type: 'image/jpeg' })]);

    await noticeSays('động.jpg is larger than 1.0 MB.');
    await until(() => cards().length === 0);
    await pause(50);
    expect(asked).toEqual([]);
    // Told by its bytes, never made into a photo.
    expect(pictures.decoded).toEqual([]);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai']);
  });

  it('refuses a picture whose bytes say nothing of what it is, by the type it came with, as one it cannot read', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    await pickFromSheet('image');
    choose('image', [new File([new Uint8Array(64)], 'lạ.png', { type: 'image/png' })]);

    await noticeSays("lạ.png can't be added: the location saved in it couldn't be removed.");
    expect([asked, cards()]).toEqual([[], []]);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai']);
  });

  it('keeps the picture a refused one was to replace, and names it', async () => {
    vi.stubGlobal('createImageBitmap', () =>
      Promise.reject(new DOMException('The source image could not be decoded.', 'InvalidStateError')),
    );
    const unreadable = new File([Uint8Array.from(heic(gpsExif('II'), { method: 2, size: 300 * 1024 }))], 'lạ.heic', {
      type: 'image/heic',
    });
    const handle = await mount({ host: { upload }, defaultValue: IMAGE_DOC });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);

    button('Replace image')!.click();
    choose('image', [unreadable]);

    await until(() => notice() !== '' && !notice().startsWith('Uploading'));
    expect(notice()).toBe("lạ.heic can't be added: the location saved in it couldn't be removed.");
    expect(asked).toEqual([]);
    expect(blocks(handle.getJSON()).filter((block) => block !== 'p:')).toEqual(['image:https://example.com/old.png']);
  });

  it('makes a picture that replaces another smaller before it uploads', async () => {
    stubPictures({ 'mới.heic': [4032, 3024] });
    const handle = await mount({ host: { upload, maxFileSize: () => 2 * MB }, defaultValue: IMAGE_DOC });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);

    button('Replace image')!.click();
    choose('image', [file('mới.heic', 'image/heic', 12 * MB)]);
    await until(() => asked.length === 1);
    expect([asked[0]!.file.name, asked[0]!.file.size]).toEqual(['mới.jpg', 1.5 * MB]);

    asked[0]!.resolve('https://example.com/moi.jpg');
    await until(() => notice() === 'mới.heic is in.');
    expect(blocks(handle.getJSON())).toContain('image:https://example.com/moi.jpg');
  });

  it('says so under the editor when what sends a file did not load, sending nothing, and loads it again for the next', async () => {
    stubPictures({ 'ảnh.jpg': [4032, 3024], 'mới.jpg': [4032, 3024] });
    const handle = await mount({
      host: { upload },
      defaultValue: { type: 'doc', content: [...IMAGE_DOC.content!, p('Một')] },
    });

    // A replacement says so under the editor, and the picture stays as it was.
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    loading.failures = 1;
    button('Replace image')!.click();
    choose('image', [file('mới.jpg', 'image/jpeg', 3 * MB)]);
    await until(() => notice() === 'Could not upload mới.jpg. Try again.');

    // Files to put in show no card, which loads with what sends them: the
    // notice says they did not go, and their place goes with them.
    tiptap().commands.setTextSelection(endOf('Một'));
    loading.failures = 1;
    await pickFromSheet('image');
    choose('image', [file('ảnh.jpg', 'image/jpeg', 3 * MB), file('b.pdf', 'application/pdf')]);
    await until(() => notice() === 'Could not upload ảnh.jpg. Try again. Could not upload b.pdf. Try again.');
    expect([cards(), asked]).toEqual([[], []]);

    // The next file loads it again, and goes in where it was picked for.
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.jpg', 'image/jpeg', 3 * MB)]);
    await until(() => asked.length === 1);
    expect([asked[0]!.file.name, asked[0]!.file.size]).toEqual(['ảnh.jpg', 1.5 * MB]);
    asked[0]!.resolve('https://example.com/anh.jpg');
    await until(() => cards().length === 0);

    expect(blocks(handle.getJSON())).toEqual([
      'image:https://example.com/old.png',
      'p:Một',
      'image:https://example.com/anh.jpg',
      'p:',
    ]);
  });

  it('holds the place of files pasted while what sends them loads, and follows it through edits before it', async () => {
    let load!: () => void;
    loading.held = new Promise<void>((resolve) => {
      load = resolve;
    });
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('ảnh.png', 'image/png')]) });
    await pause(20);
    // No card yet: what draws it loads with what sends the file.
    expect([cards(), asked]).toEqual([[], []]);

    // A line put in above it meanwhile, as a collaborator might: its place moves with it.
    tiptap().commands.insertContentAt(0, '<p>Đầu</p>');
    tiptap().commands.setTextSelection(endOf('Đầu'));
    load();
    await until(() => asked.length === 1);
    expect(shown()).toEqual(['p:Đầu', 'p:Một', 'p:Hai', 'card:ảnh.png']);
    // Its card took the place held for it (the first id this editor gave), which is held no more.
    expect([cardPlace(tiptap().state, 1), cardPlace(tiptap().state, 2)?.id]).toEqual([null, 2]);

    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Đầu', 'p:Một', 'p:Hai', 'image:https://example.com/a.png', 'p:']);
  });

  it('keeps the cards drawn, and the focus on one, while files pasted later hold their place', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    choose('image', [file('1.png', 'image/png')]);
    await until(() => asked.length === 1);
    // The sheet's pick gives the text its focus back in an animation frame,
    // which the editor's focus command waits for. Under load that frame can
    // come after the focus moved on to Cancel, and take it away, so the focus
    // goes on only once the text has it.
    await until(() => tiptap().view.hasFocus());
    // Reached with Tab.
    const cancel = action(cards()[0]!, 'cancel');
    cancel.focus();

    // Their place is held at once, with nothing of its own to draw: the card
    // drawn stays as it was, and the focus on it.
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('2.png', 'image/png')]) });
    expect(document.activeElement).toBe(cancel);
    await until(() => asked.length === 2);
    expect(document.activeElement).toBe(cancel);
    expect(shown()).toEqual(['p:Một', 'card:1.png', 'p:Hai', 'card:2.png']);

    asked[0]!.resolve('https://example.com/1.png');
    asked[1]!.resolve('https://example.com/2.png');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'image:https://example.com/1.png',
      'p:Hai',
      'image:https://example.com/2.png',
      'p:',
    ]);
  });

  it('puts nothing in, and says so, when the editor takes no edits by the time what sends the files has loaded', async () => {
    let load!: () => void;
    loading.held = new Promise<void>((resolve) => {
      load = resolve;
    });
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('ảnh.png', 'image/png')]) });
    await pause(20);

    tiptap().setEditable(false);
    load();
    await until(() => notice() !== '');

    expect(notice()).toBe("This can't be edited right now.");
    expect([cards(), asked]).toEqual([[], []]);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai']);
  });

  it("says so under the editor when what sends a slider's new pictures did not load", async () => {
    const handle = await mount({ host: { upload }, defaultValue: CAROUSEL_DOC });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);
    const before = handle.getJSON();
    loading.failures = 1;
    button('Add picture slide')!.click();
    choose('image', [file('1.png', 'image/png'), file('2.png', 'image/png')]);

    await until(() => notice() !== '');
    expect(notice()).toBe('Could not upload 1.png. Try again. Could not upload 2.png. Try again.');
    expect(asked).toEqual([]);
    expect(handle.getJSON()).toEqual(before);
  });

  it('refuses what is not a picture from the picture picker, though its filter was turned off', async () => {
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    await pickFromSheet('image');
    choose('image', [file('a.png', 'image/png'), file('b.pdf', 'application/pdf')]);
    await until(() => asked.length === 1);

    expect(asked[0]!.file.name).toBe('a.png');
    await noticeSays("b.pdf can't be added: this type of file isn't accepted.");
  });

  it('lets several pictures or files be picked at once, but one video', async () => {
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    for (const media of MEDIA) {
      tiptap().commands.setTextSelection(1);
      await pickFromSheet(media);
      expect([media, picker(media).multiple]).toEqual([media, media !== 'video']);
      // Closed with nothing picked.
      picker(media).dispatchEvent(new Event('cancel'));
    }
  });

  it('uploads files pasted with no text, where the selection ends', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));

    const event = fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('chụp.png', 'image/png'), file('ghi.m4a', 'audio/mp4')]),
    });
    expect(event.defaultPrevented).toBe(true);
    await until(() => asked.length === 2);
    // A picture as a picture; a sound, as anything else, as a file.
    expect([askedFor('chụp.png').options.kind, askedFor('ghi.m4a').options.kind]).toEqual(['image', 'file']);
    expect(shown()).toEqual(['p:Một', 'card:chụp.png', 'card:ghi.m4a', 'p:Hai']);

    askedFor('chụp.png').resolve('https://example.com/chup.png');
    askedFor('ghi.m4a').resolve('https://example.com/ghi.m4a');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'image:https://example.com/chup.png', 'file:ghi.m4a', 'p:Hai']);
  });

  it('pastes the text of a clipboard that has text, and no file', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));

    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('bảng.png', 'image/png')], ' và chữ') });
    await pause(20);

    expect(asked).toEqual([]);
    expect(cards()).toEqual([]);
    expect(blocks(handle.getJSON())).toEqual(['p:Một và chữ', 'p:Hai']);
  });

  it("uploads the files of a file manager's copy, whose text only names them, or gives their paths", async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));

    const named = fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer(
        [file('ảnh.png', 'image/png'), file('bảng.pdf', 'application/pdf', 300)],
        'ảnh.png\nbảng.pdf',
      ),
    });
    await until(() => asked.length === 2);
    const located = fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('ghi.m4a', 'audio/mp4')], 'file:///home/user/T%C3%A0i%20li%E1%BB%87u/ghi.m4a'),
    });
    await until(() => asked.length === 3);

    expect([named.defaultPrevented, located.defaultPrevented]).toEqual([true, true]);
    expect(asked.map((one) => one.file.name).sort()).toEqual(['bảng.pdf', 'ghi.m4a', 'ảnh.png']);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'p:Hai']);
  });

  it("pastes a clipboard's HTML, though its text only names its files: a page's copy, not a file manager's", async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Một'));

    fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('ảnh.png', 'image/png')], 'ảnh.png', '<p>ảnh.png</p>'),
    });
    await pause(20);

    expect([asked, cards()]).toEqual([[], []]);
    expect(blocks(handle.getJSON())).toEqual(['p:Mộtảnh.png', 'p:Hai']);
  });

  it('takes a HEIC photo pasted with no type as a picture, by its name, and makes it smaller', async () => {
    stubPictures({ 'IMG_0001.HEIC': [4032, 3024] });
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.setTextSelection(endOf('Hai'));

    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('IMG_0001.HEIC', '', 12 * MB)]) });
    await until(() => asked.length === 1);

    expect([asked[0]!.options.kind, asked[0]!.file.name, asked[0]!.file.type, asked[0]!.file.size]).toEqual([
      'image',
      'IMG_0001.jpg',
      'image/jpeg',
      1.5 * MB,
    ]);
    expect(shown()).toEqual(['p:Một', 'p:Hai', 'card:IMG_0001.HEIC']);
  });

  it('puts files dropped on the editor where they were dropped, and shows where while they are dragged', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const { view } = tiptap();
    const root = element.querySelector('.zre')!;
    // jsdom lays nothing out: the point dropped at is in "Một", the selection
    // at the end of "Hai".
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });
    tiptap().commands.setTextSelection(endOf('Hai'));

    // Text dragged over it says nothing; files do, until they leave.
    fire(view.dom, 'dragenter', { dataTransfer: transfer([], 'chữ') });
    await pause(20);
    expect(root.classList.contains('zre--drop')).toBe(false);
    fire(view.dom, 'dragenter', { dataTransfer: { types: ['Files'] } });
    await until(() => root.classList.contains('zre--drop'));
    fire(view.dom, 'dragleave', {});
    await until(() => !root.classList.contains('zre--drop'));

    fire(view.dom, 'dragenter', { dataTransfer: { types: ['Files'] } });
    await until(() => root.classList.contains('zre--drop'));
    const event = fire(view.dom, 'drop', {
      dataTransfer: transfer([file('bảng.pdf', 'application/pdf', 300)]),
      clientX: 10,
      clientY: 10,
    });
    expect(event.defaultPrevented).toBe(true);
    await until(() => !root.classList.contains('zre--drop'));
    await until(() => asked.length === 1);
    expect(asked[0]!.options.kind).toBe('file');
    expect(shown()).toEqual(['p:Một', 'card:bảng.pdf', 'p:Hai']);

    asked[0]!.resolve('https://example.com/bang.pdf');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'file:bảng.pdf', 'p:Hai']);
  });

  it('refuses files dropped on its toolbar, a little off the text, and leaves text dragged there, and the text its drops', async () => {
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES });
    const { view } = tiptap();
    const onToolbar = element.querySelector('.zre-dock button')!;

    // Files over the toolbar: the drop is refused there, and the browser opens nothing.
    const files = dragged([file('bảng.pdf', 'application/pdf', 300)]);
    expect(fire(onToolbar, 'dragover', { dataTransfer: files }).defaultPrevented).toBe(true);
    expect(files.dropEffect).toBe('none');
    const dropped = dragged([file('bảng.pdf', 'application/pdf', 300)]);
    expect(fire(onToolbar, 'drop', { dataTransfer: dropped, clientX: 10, clientY: 10 }).defaultPrevented).toBe(true);
    expect(dropped.dropEffect).toBe('none');

    // Text dragged there is the browser's, as before.
    const text = dragged([], 'chữ');
    expect(fire(onToolbar, 'dragover', { dataTransfer: text }).defaultPrevented).toBe(false);
    expect(fire(onToolbar, 'drop', { dataTransfer: text }).defaultPrevented).toBe(false);
    expect(text.dropEffect).toBe('copy');
    await pause(50);
    expect(asked).toEqual([]);
    expect(shown()).toEqual(['p:Một', 'p:Hai']);

    // Files over the text may be dropped there, and go in where they were dropped.
    const onText = dragged([file('bảng.pdf', 'application/pdf', 300)]);
    expect(fire(view.dom, 'dragover', { dataTransfer: onText }).defaultPrevented).toBe(true);
    expect(onText.dropEffect).toBe('copy');
    // jsdom lays nothing out: the point dropped at is in "Một". (Only now: over
    // the text, the drop cursor would be drawn there, which jsdom cannot.)
    view.posAtCoords = () => ({ pos: 2, inside: -1, affinity: 0 });
    expect(fire(view.dom, 'drop', { dataTransfer: onText, clientX: 10, clientY: 10 }).defaultPrevented).toBe(true);
    expect(onText.dropEffect).toBe('copy');
    await until(() => asked.length === 1);
    expect(shown()).toEqual(['p:Một', 'card:bảng.pdf', 'p:Hai']);
    asked[0]!.resolve('https://example.com/bang.pdf');
    await until(() => cards().length === 0);
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'file:bảng.pdf', 'p:Hai']);
  });

  it("refuses files dropped on a phone's dock, which rides the keyboard outside the editor's frame", async () => {
    touchScreen();
    await mount({ host: { upload }, defaultValue: TWO_LINES });
    tiptap().commands.focus();
    await until(() => document.querySelector('.zre-dock') !== null);
    const dock = document.querySelector('.zre-dock')!;
    expect(element.contains(dock)).toBe(false);
    const onDock = dock.querySelector('button')!;

    const files = dragged([file('ảnh.png', 'image/png')]);
    expect(fire(onDock, 'dragover', { dataTransfer: files }).defaultPrevented).toBe(true);
    expect(files.dropEffect).toBe('none');
    const dropped = dragged([file('ảnh.png', 'image/png')]);
    expect(fire(onDock, 'drop', { dataTransfer: dropped, clientX: 10, clientY: 10 }).defaultPrevented).toBe(true);
    expect(dropped.dropEffect).toBe('none');
    await pause(50);
    expect(asked).toEqual([]);
    expect(shown()).toEqual(['p:Một', 'p:Hai']);
  });

  it('leaves files dragged onto it to the page while it takes none: with no upload, or read-only', async () => {
    await mount({ defaultValue: TWO_LINES });
    const onToolbar = element.querySelector('.zre-dock button')!;
    const files = dragged([file('ảnh.png', 'image/png')]);
    expect(fire(onToolbar, 'dragover', { dataTransfer: files }).defaultPrevented).toBe(false);
    expect(fire(onToolbar, 'drop', { dataTransfer: files, clientX: 10, clientY: 10 }).defaultPrevented).toBe(false);
    expect(files.dropEffect).toBe('copy');
    mounted!.destroy();
    mounted = null;

    // Read-only, its text takes no drop, whatever the host uploads, and nothing refuses one for the page.
    await mount({ host: { upload }, defaultValue: TWO_LINES, readOnly: true });
    const { view } = tiptap();
    const onText = dragged([file('ảnh.png', 'image/png')]);
    expect(fire(view.dom, 'dragover', { dataTransfer: onText }).defaultPrevented).toBe(false);
    expect(fire(view.dom, 'drop', { dataTransfer: onText, clientX: 10, clientY: 10 }).defaultPrevented).toBe(false);
    expect(onText.dropEffect).toBe('copy');
    await pause(50);
    expect(asked).toEqual([]);
  });

  it('adds several pictures as slides after the one in view, in their order, the last selected', async () => {
    const handle = await mount({ host: { upload }, defaultValue: CAROUSEL_DOC });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);
    button('Add picture slide')!.click();
    expect(picker('image').multiple).toBe(true);
    choose('image', [file('1.png', 'image/png'), file('2.png', 'image/png'), file('3.png', 'image/png')]);

    // One at a time, behind the notice, each in as soon as it is up, and named once it is.
    for (const name of ['1', '2', '3']) {
      await until(() => asked.length === Number(name));
      await noticeSays(`Uploading ${name}.png…`);
      asked[Number(name) - 1]!.resolve(`https://example.com/${name}.png`);
    }
    await until(() => notice() === '3.png is in.');

    expect(blocks(handle.getJSON())).toEqual([
      'p:Trước',
      'carousel',
      'image:https://example.com/old.png',
      'image:https://example.com/1.png',
      'image:https://example.com/2.png',
      'image:https://example.com/3.png',
      'p:',
    ]);
    const { selection } = tiptap().state;
    expect(selection instanceof NodeSelection && selection.node.attrs['src']).toBe('https://example.com/3.png');
  });

  it.each([
    [['1'], 'The image slider went while the picture uploaded, so it went in on its own.'],
    [['1', '2'], 'The image slider went while the pictures uploaded, so 2 pictures went in on their own.'],
  ])('says how many of %j went in on their own once their image slider went', async (names, said) => {
    const handle = await mount({ host: { upload }, defaultValue: CAROUSEL_DOC });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);
    button('Add picture slide')!.click();
    choose(
      'image',
      names.map((name) => file(`${name}.png`, 'image/png')),
    );
    await until(() => asked.length === 1);

    // The slider deleted while the first uploads.
    const at = endOf('Trước') + 1;
    tiptap().commands.deleteRange({ from: at, to: at + tiptap().state.doc.nodeAt(at)!.nodeSize });
    for (const [index, name] of names.entries()) {
      await until(() => asked.length === index + 1);
      asked[index]!.resolve(`https://example.com/${name}.png`);
    }

    await until(() => notice() === said);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Trước',
      ...names.map((name) => `image:https://example.com/${name}.png`),
      'p:',
    ]);
  });

  it('says how far a replacement has got, in whole percent, at most every 250 ms', async () => {
    const handle = await mount({ host: { upload }, defaultValue: IMAGE_DOC });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);

    button('Replace image')!.click();
    // One file replaces one.
    expect(picker('image').multiple).toBe(false);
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
    await until(() => notice() === 'mới.png is in.');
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

  it('starts nothing that waited for what sends it once the editor is taken out', async () => {
    let load!: () => void;
    loading.held = new Promise<void>((resolve) => {
      load = resolve;
    });
    await mount({ host: { upload }, defaultValue: { type: 'doc', content: [...IMAGE_DOC.content!, p('Một')] } });
    // A replacement, behind the notice under the editor...
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('mới.png', 'image/png')]);
    // ...and a picture to put in, both waiting for what sends them, which
    // draws the picture's card too.
    tiptap().commands.setTextSelection(endOf('Một'));
    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await pause(20);
    expect(cards()).toEqual([]);

    mounted!.destroy();
    mounted = null;
    load();
    await pause(50);

    expect(asked).toEqual([]);
  });

  it('counts the files on their way for the host, a failed one too, until each is in, called off or removed', async () => {
    const told = vi.fn();
    // The count as each change comes out: the document and the count agree.
    const changes: [pictures: number, pending: number][] = [];
    const handle = await mount({
      host: { upload },
      defaultValue: TWO_LINES,
      onPendingUploadsChange: told,
      onChange: (doc) =>
        changes.push([
          blocks(doc).filter((block) => block.startsWith('image:')).length,
          mounted!.handle!.pendingUploads(),
        ]),
    });
    expect(handle.pendingUploads()).toBe(0);
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose(
      'image',
      ['1', '2', '3', '4'].map((name) => file(`${name}.png`, 'image/png')),
    );

    // Picked together: on their way at once, and the host told once.
    expect(handle.pendingUploads()).toBe(4);
    await until(() => asked.length === 4);
    expect(told.mock.calls).toEqual([[4, 0]]);

    // A failed one waits for Retry or Remove: still on its way.
    askedFor('1.png').reject(new Error('offline'));
    askedFor('4.png').reject(new Error('offline'));
    await until(() => cards().filter((card) => card.dataset['phase'] === 'failed').length === 2);
    expect(handle.pendingUploads()).toBe(4);
    await until(() => told.mock.lastCall?.[1] === 2);

    // Called off, then one in.
    action(cards()[1]!, 'cancel').click();
    expect(handle.pendingUploads()).toBe(3);
    await until(() => told.mock.lastCall?.[0] === 3);
    askedFor('3.png').resolve('https://example.com/3.png');
    await until(() => cards().length === 2);
    expect(handle.pendingUploads()).toBe(2);
    await until(() => told.mock.lastCall?.[0] === 2);

    // Sent again, it is still on its way until it is in; the other one removed.
    action(cards()[0]!, 'retry').click();
    await until(() => asked.length === 5);
    expect(handle.pendingUploads()).toBe(2);
    asked[4]!.resolve('https://example.com/1.png');
    await until(() => cards().length === 1);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => told.mock.lastCall?.[0] === 1);
    action(cards()[0]!, 'remove').click();
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.lastCall?.[0] === 0);
    await pause(20);

    // Each with how many of them failed: the two that failed together, told once.
    expect(told.mock.calls).toEqual([
      [4, 0],
      [4, 2],
      [3, 2],
      [2, 2],
      [2, 1],
      [1, 1],
      [0, 0],
    ]);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Một',
      'p:Hai',
      'image:https://example.com/1.png',
      'image:https://example.com/3.png',
      'p:',
    ]);
    // As each picture went in, it was counted off already.
    expect(changes).toEqual([
      [1, 2],
      [2, 1],
    ]);
  });

  it('tells the host of a failure, and of a Retry, though as many files are on their way', async () => {
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: told });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('1.png', 'image/png')]) });
    await until(() => asked.length === 1);
    expect(told.mock.calls).toEqual([[1, 0]]);

    asked[0]!.reject(new Error('offline'));
    await until(() => told.mock.calls.length === 2);
    expect(told.mock.lastCall).toEqual([1, 1]);

    action(cards()[0]!, 'retry').click();
    await until(() => told.mock.calls.length === 3);
    expect(told.mock.lastCall).toEqual([1, 0]);

    // Failed once more, then removed.
    await until(() => asked.length === 2);
    asked[1]!.reject(new Error('offline'));
    await until(() => told.mock.calls.length === 4);
    expect(told.mock.lastCall).toEqual([1, 1]);
    action(cards()[0]!, 'remove').click();
    await until(() => told.mock.calls.length === 5);
    expect(told.mock.lastCall).toEqual([0, 0]);
    expect(handle.pendingUploads()).toBe(0);
  });

  it('counts files from the moment their place is held, while what sends them loads', async () => {
    let load!: () => void;
    loading.held = new Promise<void>((resolve) => {
      load = resolve;
    });
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: told });
    tiptap().commands.setTextSelection(endOf('Hai'));

    fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('1.png', 'image/png'), file('2.png', 'image/png')]),
    });
    // No card yet, and no upload asked for: on their way all the same.
    expect(handle.pendingUploads()).toBe(2);
    await until(() => told.mock.calls.length === 1);
    expect([cards(), asked, told.mock.calls]).toEqual([[], [], [[2, 0]]]);

    load();
    await until(() => asked.length === 2);
    expect(handle.pendingUploads()).toBe(2);
    askedFor('1.png').resolve('https://example.com/1.png');
    await until(() => cards().length === 1);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => told.mock.calls.length === 2);
    askedFor('2.png').resolve('https://example.com/2.png');
    await until(() => cards().length === 0);
    await until(() => told.mock.calls.length === 3);

    expect(told.mock.calls).toEqual([
      [2, 0],
      [1, 0],
      [0, 0],
    ]);
    expect(handle.pendingUploads()).toBe(0);
  });

  it('stops counting files that never show as cards: what sends them did not load, or the editor took no edits by then', async () => {
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: told });
    tiptap().commands.setTextSelection(endOf('Hai'));

    loading.failures = 1;
    fire(tiptap().view.dom, 'paste', { clipboardData: transfer([file('1.png', 'image/png')]) });
    expect(handle.pendingUploads()).toBe(1);
    await noticeSays('Could not upload 1.png. Try again.');
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 2);

    let load!: () => void;
    loading.held = new Promise<void>((resolve) => {
      load = resolve;
    });
    fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('2.png', 'image/png'), file('3.png', 'image/png')]),
    });
    expect(handle.pendingUploads()).toBe(2);
    await until(() => told.mock.calls.length === 3);
    tiptap().setEditable(false);
    load();
    await noticeSays("This can't be edited right now.");
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 4);

    expect(told.mock.calls).toEqual([
      [1, 0],
      [0, 0],
      [2, 0],
      [0, 0],
    ]);
    expect([cards(), asked]).toEqual([[], []]);
  });

  it('stops counting a file refused at once, by its type or its size, or once it was made ready', async () => {
    stubPictures({ 'chụp.png': [1200, 800] });
    const told = vi.fn();
    const handle = await mount({
      host: { upload, maxFileSize: () => 2 * MB },
      defaultValue: TWO_LINES,
      onPendingUploadsChange: told,
    });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [
      file('a.png', 'image/png'),
      file('b.pdf', 'application/pdf'),
      file('quay.gif', 'image/gif', 3 * MB),
      file('chụp.png', 'image/png', 3 * MB),
    ]);
    expect(handle.pendingUploads()).toBe(4);

    // The PDF and the GIF are refused as they are checked; the screenshot, which comes out no smaller, once
    // it was made ready.
    await noticeSays(
      "b.pdf can't be added: this type of file isn't accepted. quay.gif is larger than 2.0 MB. chụp.png is larger than 2.0 MB.",
    );
    await until(() => asked.length === 1);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => told.mock.lastCall?.[0] === 1);
    asked[0]!.resolve('https://example.com/a.png');
    await until(() => cards().length === 0);
    await until(() => told.mock.lastCall?.[0] === 0);

    expect(told.mock.calls).toEqual([
      [4, 0],
      [2, 0],
      [1, 0],
      [0, 0],
    ]);
  });

  it('counts a replacement until it is in, or not', async () => {
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: IMAGE_DOC, onPendingUploadsChange: told });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);

    button('Replace image')!.click();
    choose('image', [file('mới.png', 'image/png')]);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => asked.length === 1);
    await until(() => told.mock.calls.length === 1);
    asked[0]!.resolve('https://example.com/new.png');
    await until(() => notice() === 'mới.png is in.');
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 2);

    // One that fails is over too: nothing waits for it.
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('khác.png', 'image/png')]);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => asked.length === 2);
    asked[1]!.reject(new Error('offline'));
    await until(() => notice() === 'Could not upload khác.png. Try again.');
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 4);

    expect(told.mock.calls).toEqual([
      [1, 0],
      [0, 0],
      [1, 0],
      [0, 0],
    ]);
    expect(blocks(handle.getJSON()).filter((block) => block !== 'p:')).toEqual(['image:https://example.com/new.png']);
  });

  it("counts an image slider's new pictures, each until it is in, or not", async () => {
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: CAROUSEL_DOC, onPendingUploadsChange: told });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);

    // What sends them did not load: none of them is on its way any more.
    loading.failures = 1;
    button('Add picture slide')!.click();
    choose('image', [file('1.png', 'image/png'), file('2.png', 'image/png')]);
    expect(handle.pendingUploads()).toBe(2);
    await noticeSays('Could not upload 1.png. Try again. Could not upload 2.png. Try again.');
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 2);

    // Each on its way until it is in, or failed, as nothing waits for it.
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);
    button('Add picture slide')!.click();
    choose('image', [file('3.png', 'image/png'), file('4.png', 'image/png'), file('5.png', 'image/png')]);
    expect(handle.pendingUploads()).toBe(3);
    await until(() => asked.length === 1);
    asked[0]!.resolve('https://example.com/3.png');
    await until(() => asked.length === 2);
    expect(handle.pendingUploads()).toBe(2);
    await until(() => told.mock.lastCall?.[0] === 2);
    asked[1]!.reject(new Error('offline'));
    await until(() => asked.length === 3);
    expect(handle.pendingUploads()).toBe(1);
    await until(() => told.mock.lastCall?.[0] === 1);
    asked[2]!.resolve('https://example.com/5.png');
    await until(() => handle.pendingUploads() === 0);
    await until(() => told.mock.lastCall?.[0] === 0);

    expect(told.mock.calls).toEqual([
      [2, 0],
      [0, 0],
      [3, 0],
      [2, 0],
      [1, 0],
      [0, 0],
    ]);
    expect(blocks(handle.getJSON())).toEqual([
      'p:Trước',
      'carousel',
      'image:https://example.com/old.png',
      'image:https://example.com/3.png',
      'image:https://example.com/5.png',
      'p:',
    ]);
  });

  /**
   * What the host is told, each with the pictures the document holds then:
   * a page that saves on 0 saves what was uploaded.
   */
  const toldWithPictures = () => {
    const told: [count: number, pictures: string[]][] = [];
    const pictures = () => blocks(mounted!.handle!.getJSON()).filter((block) => block.startsWith('image:'));

    return { told, pictures, tell: (count: number) => told.push([count, pictures()]) };
  };

  it('tells the host 0 only once a picture put in is in the document', async () => {
    const { told, tell } = toldWithPictures();
    await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: tell });
    tiptap().commands.setTextSelection(endOf('Hai'));
    await pickFromSheet('image');
    choose('image', [file('1.png', 'image/png')]);
    await until(() => asked.length === 1);
    asked[0]!.resolve('https://example.com/1.png');
    await until(() => told.length === 2);

    expect(told).toEqual([
      [1, []],
      [0, ['image:https://example.com/1.png']],
    ]);
  });

  it('tells the host 0 only once a replacement is in the document, and counts it off as it goes in', async () => {
    const { told, pictures, tell } = toldWithPictures();
    // The count as each change comes out.
    const changes: [pictures: string[], pending: number][] = [];
    await mount({
      host: { upload },
      defaultValue: IMAGE_DOC,
      onPendingUploadsChange: tell,
      onChange: () => changes.push([pictures(), mounted!.handle!.pendingUploads()]),
    });
    tiptap().commands.setNodeSelection(0);
    await until(() => button('Replace image') !== null);
    button('Replace image')!.click();
    choose('image', [file('mới.png', 'image/png')]);
    await until(() => asked.length === 1);
    asked[0]!.resolve('https://example.com/new.png');
    await until(() => told.length === 2);

    expect(told).toEqual([
      [1, ['image:https://example.com/old.png']],
      [0, ['image:https://example.com/new.png']],
    ]);
    // As the new picture went in, it was counted off already.
    expect(changes.filter(([now]) => now.includes('image:https://example.com/new.png'))).toEqual([
      [['image:https://example.com/new.png'], 0],
    ]);
  });

  it("tells the host 0 only once an image slider's new picture is in the document", async () => {
    const { told, tell } = toldWithPictures();
    await mount({ host: { upload }, defaultValue: CAROUSEL_DOC, onPendingUploadsChange: tell });
    tiptap().commands.setNodeSelection(endOf('Trước') + 2);
    await until(() => button('Add picture slide') !== null);
    button('Add picture slide')!.click();
    choose('image', [file('3.png', 'image/png')]);
    await until(() => asked.length === 1);
    asked[0]!.resolve('https://example.com/3.png');
    await until(() => told.length === 2);

    expect(told).toEqual([
      [1, ['image:https://example.com/old.png']],
      [0, ['image:https://example.com/old.png', 'image:https://example.com/3.png']],
    ]);
  });

  it('ends the count once the editor is taken out, and tells nothing when none was on its way', async () => {
    const told = vi.fn();
    const handle = await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: told });
    tiptap().commands.setTextSelection(endOf('Hai'));
    fire(tiptap().view.dom, 'paste', {
      clipboardData: transfer([file('1.png', 'image/png'), file('2.png', 'image/png')]),
    });
    await until(() => asked.length === 2);
    askedFor('1.png').reject(new Error('offline'));
    await until(() => cards()[0]?.dataset['phase'] === 'failed');
    expect(handle.pendingUploads()).toBe(2);
    await until(() => told.mock.calls.length === 2);

    mounted!.destroy();
    mounted = null;
    expect(handle.pendingUploads()).toBe(0);
    await until(() => told.mock.calls.length === 3);
    expect(told.mock.calls).toEqual([
      [2, 0],
      [2, 1],
      [0, 0],
    ]);

    // An editor nothing was uploaded in, taken out: nothing to tell.
    const quiet = vi.fn();
    await mount({ host: { upload }, defaultValue: TWO_LINES, onPendingUploadsChange: quiet });
    mounted!.destroy();
    mounted = null;
    await pause(20);
    expect(quiet).not.toHaveBeenCalled();
  });
});
