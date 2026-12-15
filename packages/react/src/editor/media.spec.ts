import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import {
  downloadName,
  embedState,
  MEDIA_WIDTHS,
  mediaRatio,
  mediaState,
  selectedEmbed,
  selectedMedia,
  setMediaAttrs,
  sizeAttrs,
} from './media.js';

describe('media', () => {
  let editor: Editor;

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content: [...content, { type: 'paragraph' }] },
    });
  };

  afterEach(() => editor?.destroy());

  it('reads the selected picture, video or file, and nothing else', () => {
    create(
      { type: 'image', attrs: { src: 'https://cdn.example.com/a.png', alt: 'Mèo', width: MEDIA_WIDTHS.medium } },
      { type: 'file', attrs: { src: 'https://cdn.example.com/f.pdf', name: 'Báo cáo.pdf' } },
    );

    editor.commands.setNodeSelection(0);
    expect(selectedMedia(editor.state)?.pos).toBe(0);
    expect(mediaState(editor.state)).toEqual({
      kind: 'image',
      src: 'https://cdn.example.com/a.png',
      alt: 'Mèo',
      name: null,
      size: 'medium',
      inCarousel: false,
      align: null,
      radius: null,
      playback: { autoplay: false, muted: false, loop: false, controls: true },
    });

    editor.commands.setNodeSelection(1);
    expect(mediaState(editor.state)).toMatchObject({ kind: 'file', name: 'Báo cáo.pdf', size: 'full' });

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(mediaState(editor.state)).toBeNull();
  });

  it("reads schema 2's place, corners and playback as both views draw them", () => {
    create(
      { type: 'image', attrs: { src: 'https://cdn.example.com/a.png', align: 'center', radius: 12 } },
      {
        type: 'video',
        attrs: { src: 'https://cdn.example.com/v.mp4', align: 'right', autoplay: true, controls: false },
      },
      { type: 'file', attrs: { src: 'https://cdn.example.com/f.pdf', name: 'Báo cáo.pdf' } },
    );

    editor.commands.setNodeSelection(0);
    expect(mediaState(editor.state)).toMatchObject({ align: 'center', radius: 12 });
    editor.commands.setNodeSelection(1);
    expect(mediaState(editor.state)).toMatchObject({
      align: 'right',
      radius: null,
      playback: { autoplay: true, muted: false, loop: false, controls: false },
    });
    editor.commands.setNodeSelection(2);
    expect(mediaState(editor.state)).toMatchObject({ align: null, radius: null });
  });

  it('sets canonical values on the selected picture or embed in one undo step, which stays selected', () => {
    create(
      { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } },
      { type: 'embed', attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' } },
    );
    const run = (attrs: Record<string, unknown>) =>
      editor.commands.command(({ state, dispatch }) => setMediaAttrs(attrs)(state, dispatch));

    editor.commands.setNodeSelection(0);
    expect(run({ align: 'center', radius: 16 })).toBe(true);
    expect(editor.state.doc.child(0).attrs).toMatchObject({ align: 'center', radius: 16 });
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(selectedMedia(editor.state)?.pos).toBe(0);
    editor.commands.undo();
    expect(editor.state.doc.child(0).attrs).toMatchObject({ align: null, radius: null });

    editor.commands.setNodeSelection(1);
    expect(selectedEmbed(editor.state)?.pos).toBe(1);
    run({ align: 'right' });
    expect(embedState(editor.state)).toEqual({ align: 'right' });

    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(run({ align: 'center' })).toBe(false);
    expect(embedState(editor.state)).toBeNull();
  });

  it("says when the picture is a carousel's slide: it fills the carousel's shape", () => {
    create({ type: 'carousel', content: [{ type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }] });

    editor.commands.setNodeSelection(1);
    expect(mediaState(editor.state)).toMatchObject({ kind: 'image', inCarousel: true });
  });

  it('names a size by its preset, Full without one, custom otherwise; and offers no address it may not open', () => {
    create(
      { type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 250 } },
      { type: 'image', attrs: { src: 'javascript:alert(1)' } },
    );

    editor.commands.setNodeSelection(0);
    expect(mediaState(editor.state)?.size).toBe('custom');
    editor.commands.setNodeSelection(1);
    expect(mediaState(editor.state)).toMatchObject({ size: 'full', src: null });
  });

  it("sizes by the media's ratio when it is known, and clears the size for Full", () => {
    create({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png', width: 400, height: 300 } });
    const node = editor.state.doc.child(0);

    // Not loaded (jsdom loads nothing): the stored size's ratio.
    expect(mediaRatio(editor.view, 0, node)).toBe(0.75);
    expect(sizeAttrs(MEDIA_WIDTHS.small, 0.75)).toEqual({ width: 200, height: 150 });
    expect(sizeAttrs(MEDIA_WIDTHS.small, null)).toEqual({ width: 200, height: null });
    expect(sizeAttrs(null, 0.75)).toEqual({ width: null, height: null });
  });

  it('makes a safe name to save a file as', () => {
    expect(downloadName('Báo cáo quý 3.pdf', 'file')).toBe('Báo cáo quý 3.pdf');
    expect(downloadName('../../etc/passwd', 'file')).toBe('etc passwd');
    expect(downloadName('a\u0000b\nc<d>e:f"g|h?i*j.pdf', 'file')).toBe('a b c d e f g h i j.pdf');
    expect(downloadName('C:\\Users\\x\\report.pdf', 'file')).toBe('C Users x report.pdf');
    expect(downloadName('x'.repeat(300), 'file')).toHaveLength(120);
    // A right-to-left override would show "invoiceexe.pdf"; zero-width characters hide in a name.
    expect(downloadName('invoice\u202Efdp.exe', 'file')).toBe('invoicefdp.exe');
    expect(downloadName('bá\u200Bo\u2066 cáo\uFEFF.pdf', 'file')).toBe('báo cáo.pdf');
    // A long name keeps its extension.
    const long = downloadName(`${'Báo cáo '.repeat(30)}.pdf`, 'file');
    expect(Array.from(long).length).toBeLessThanOrEqual(120);
    expect(long.endsWith('o.pdf')).toBe(true);
    expect(downloadName(`${'x'.repeat(200)}.pdf`, 'file')).toBe(`${'x'.repeat(116)}.pdf`);
    // Cut by whole characters: an emoji at the cut stays whole.
    const emoji = downloadName(`${'x'.repeat(119)}😀😀`, 'file');
    expect(emoji).toBe(`${'x'.repeat(119)}😀`);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(emoji)).toBe(false);
    for (const empty of ['', '   ', '...', '/', null, 42]) {
      expect(downloadName(empty, 'file')).toBe('file');
    }
  });
});
