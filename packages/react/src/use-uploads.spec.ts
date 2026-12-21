import type { Editor, JSONContent } from '@tiptap/core';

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

const IMAGE_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'image', attrs: { src: 'https://example.com/old.png', alt: 'Cũ' } }],
};

describe('uploads in the editor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let asked: Asked[];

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
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    asked = [];
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
  });

  const mount = async (props: RichEditorProps): Promise<RichEditorHandle> => {
    mounted = mountEditor(element, props);
    await until(() => mounted?.handle != null);

    return mounted.handle!;
  };
  const tiptap = (): Editor => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const notice = (): string => element.querySelector('.zre__notice')?.textContent ?? '';
  const button = (label: string): HTMLButtonElement | null =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  /** The files a picker's dialog hands back. */
  const choose = (media: (typeof MEDIA)[number], files: File[]) => {
    const input = element.querySelectorAll<HTMLInputElement>('input[type="file"]')[MEDIA.indexOf(media)]!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** The "+" sheet opened where the selection is, and its item for `media` pressed. */
  const pickFromSheet = async (media: (typeof MEDIA)[number]) => {
    button('Insert')!.click();
    const item = () => document.querySelector<HTMLButtonElement>(`.zre-sheet [data-item="${media}"]`);
    await until(() => item() !== null);
    item()!.click();
  };

  it('takes a host written for the file alone', async () => {
    const host: EditorHost = { upload: (picked: File) => Promise.resolve(`/uploads/${picked.name}`) };
    const handle = await mount({ host, defaultValue: '<p>Một</p>', autoFocus: true });

    await pickFromSheet('image');
    choose('image', [file('ảnh.png', 'image/png')]);
    await until(() => blocks(handle.getJSON()).includes('image:/uploads/ảnh.png'));

    // A line after it, as after any block put last.
    expect(blocks(handle.getJSON())).toEqual(['p:Một', 'image:/uploads/ảnh.png', 'p:']);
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
