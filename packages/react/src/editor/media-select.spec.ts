import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import { withEmbedFacade } from './embed-facade.js';
import { SelectMediaOnTap } from './media-select.js';
import { withMediaView } from './media-view.js';

describe('SelectMediaOnTap', () => {
  let editor: Editor;

  beforeAll(() => {
    // jsdom has none: a read-only editor asks what is under a click (prosemirror-view 1.45 on).
    document.elementFromPoint = () => null;
  });
  beforeEach(() => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({
          extend: {
            image: (image) => withMediaView(image),
            video: (video) => withMediaView(video),
            embed: (embed) => withEmbedFacade(embed, (provider) => `Play ${provider}`),
          },
        }),
        SelectMediaOnTap,
      ],
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Ảnh:' }] },
          { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } },
          { type: 'file', attrs: { src: 'https://cdn.example.com/f.pdf', name: 'Báo cáo.pdf' } },
          { type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4' } },
          {
            type: 'embed',
            attrs: { provider: 'youtube', providerId: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ' },
          },
          { type: 'horizontalRule' },
        ],
      },
    });
  });

  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
  });

  /** The click a tap sends: ProseMirror itself ignores the mouse events after a touch. */
  const tap = (element: Element | null, init: MouseEventInit = {}) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
    element?.dispatchEvent(event);
    return event;
  };
  const selected = () => {
    const { selection } = editor.state;
    return selection instanceof NodeSelection ? `${selection.node.type.name}@${selection.from}` : null;
  };

  it('selects a tapped picture or file, so its row opens', () => {
    tap(editor.view.dom.querySelector('.zre-media img'));
    expect(selected()).toBe('image@6');

    const event = tap(editor.view.dom.querySelector('a[data-type="file"]'));
    expect(selected()).toBe('file@7');
    // A file's link opens nothing in the editor.
    expect(event.defaultPrevented).toBe(true);
  });

  it('selects a tapped video and leaves the click to its controls, so play still plays', () => {
    const event = tap(editor.view.dom.querySelector('.zre-media video'));

    expect(selected()).toBe('video@8');
    expect(event.defaultPrevented).toBe(false);
  });

  it('selects a tapped embed from its card, and leaves its play button to play it', () => {
    tap(editor.view.dom.querySelector('.zre-embed__name'));
    expect(selected()).toBe('embed@9');

    editor.commands.setTextSelection(1);
    const event = tap(editor.view.dom.querySelector('.zre-embed__play'));
    expect(event.defaultPrevented).toBe(true);
    expect(selected()).toBeNull();
    expect(editor.view.dom.querySelector('.zre-embed iframe')).not.toBeNull();
  });

  it('selects a tapped divider, its line or the band around it', () => {
    tap(editor.view.dom.querySelector('hr'));
    expect(selected()).toBe('horizontalRule@10');
  });

  it('leaves a shift-click to ProseMirror: a selection being extended stays text', () => {
    editor.commands.setTextSelection({ from: 1, to: 3 });
    tap(editor.view.dom.querySelector('.zre-media img'), { shiftKey: true });

    expect(selected()).toBeNull();
  });

  it('selects nothing in a read-only editor, or from the resize handle', () => {
    editor.setEditable(false);
    tap(editor.view.dom.querySelector('.zre-media img'));
    expect(selected()).toBeNull();

    editor.setEditable(true);
    tap(editor.view.dom.querySelector('.zre-media__handle'));
    expect(selected()).toBeNull();
  });
});
