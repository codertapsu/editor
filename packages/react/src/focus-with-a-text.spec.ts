import type { JSONContent } from '@tiptap/core';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

const text = (words: string): JSONContent => ({ type: 'text', text: words });
const p = (words: string): JSONContent => ({ type: 'paragraph', content: [text(words)] });

/** What a text made elsewhere may end with: one written here has a line after it, stored with it. */
const ENDS: readonly JSONContent[] = [
  p('Hết'),
  { type: 'bulletList', content: [{ type: 'listItem', content: [p('một')] }] },
  { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p('một')] }] },
  { type: 'heading', attrs: { level: 2 }, content: [text('Hết')] },
  { type: 'blockquote', content: [p('Hết')] },
  { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } },
  { type: 'file', attrs: { src: 'https://cdn.example.com/a.pdf', name: 'a.pdf' } },
  { type: 'codeBlock', content: [text('a')] },
  { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('một')] }] }] },
  { type: 'horizontalRule' },
];
const withEnd = (end: JSONContent): JSONContent => ({ type: 'doc', content: [p('Việc'), end] });

/** Where Tiptap's focus command gives the focus while its own transaction is open, and where it does so after it. */
const DEVICES = {
  'an Android phone': () =>
    vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
      ),
  'an iPhone': () => vi.spyOn(navigator, 'platform', 'get').mockReturnValue('iPhone'),
  'Safari on a Mac': () =>
    vi
      .spyOn(navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      ),
  'any other browser': () => undefined,
} as const;

describe('an editor that opens with a text', () => {
  let mounted: MountedEditor | null = null;
  const onError = vi.fn();

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });
  beforeEach(() => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    onError.mockClear();
  });
  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  const open = async (content: JSONContent | string, props: Partial<RichEditorProps>): Promise<HTMLElement> => {
    mounted?.destroy();
    document.body.replaceChildren();
    const element = document.body.appendChild(document.createElement('div'));
    mounted = mountEditor(element, { host: {}, profile: 'comment', defaultValue: content, onError, ...props });
    await vi.waitFor(() => expect(mounted?.handle ?? onError.mock.calls[0]).toBeTruthy());

    return element;
  };
  const blocks = () => mounted?.handle?.getJSON().content?.map(({ type }) => type);

  describe.each(Object.keys(DEVICES) as (keyof typeof DEVICES)[])('takes the focus: %s', (device) => {
    it.each<[string, Partial<RichEditorProps>]>([
      ['asked to as it opens', { autoFocus: true }],
      ['asked to by its handle', { onReady: (handle) => handle?.focus() }],
    ])('%s, whatever the text ends with', async (_, props) => {
      DEVICES[device]();
      for (const end of ENDS) {
        const element = await open(withEnd(end), props);
        await vi.waitFor(() => expect(element.querySelector('.ProseMirror')).toBe(document.activeElement));

        expect(onError.mock.calls).toEqual([]);
        // With the line to go on writing in, as ever.
        expect(blocks()).toEqual(['paragraph', end.type, ...(end.type === 'paragraph' ? [] : ['paragraph'])]);
      }
    });
  });

  it('is one the editor of before stored, with a picture at its end', async () => {
    DEVICES['an Android phone']();
    const stored =
      '<body id="yoopta-clipboard" data-editor-id="e1" data-yoopta-json="{}"><p>Ảnh đây</p>' +
      '<div style="display: flex; width: 100%; justify-content: center"> ' +
      '<img data-meta-align="center" data-meta-depth="0" src="https://cdn.example.com/a.png" alt="" width="640" height="480" objectFit="contain"/> ' +
      '</div></body>';
    const element = await open(stored, { onReady: (handle) => handle?.focus() });
    await vi.waitFor(() => expect(element.querySelector('.ProseMirror')).toBe(document.activeElement));

    expect(onError.mock.calls).toEqual([]);
    expect(blocks()).toEqual(['paragraph', 'image', 'paragraph']);
  });

  it('is not changed by the focus alone, as it comes and as it goes', async () => {
    const onChange = vi.fn();
    const element = await open(withEnd(ENDS[1]!), { onChange });
    const editor = element.querySelector<HTMLElement>('.ProseMirror')!;
    editor.focus();
    expect(document.activeElement).toBe(editor);
    editor.blur();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onChange).not.toHaveBeenCalled();
    expect(blocks()).toEqual(['paragraph', 'bulletList']);
  });
});
