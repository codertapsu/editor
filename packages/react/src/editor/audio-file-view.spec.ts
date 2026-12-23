import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

import { withAudioPlayer } from './audio-file-view.js';
import { SelectMediaOnTap } from './media-select.js';

const VOICE = { src: 'https://example.com/ghi-am.m4a', name: 'Ghi âm.m4a', size: 12, format: 'm4a' };

describe('a sound file in the editor', () => {
  let editor: Editor;

  beforeEach(() => {
    window.HTMLMediaElement.prototype.pause = vi.fn();
  });

  afterEach(() => {
    editor.destroy();
    document.body.replaceChildren();
  });

  const create = (attrs: Record<string, unknown>, storage?: Storage) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { file: (file) => withAudioPlayer(file, storage) } }),
        SelectMediaOnTap,
      ],
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Nghe:' }] },
          { type: 'file', attrs },
        ],
      },
    });
  };
  const player = () => editor.view.dom.querySelector('audio');
  const card = () => editor.view.dom.querySelector<HTMLAnchorElement>('a[data-type="file"]');
  const set = (attrs: Record<string, unknown>) =>
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(7, undefined, { ...editor.state.doc.nodeAt(7)?.attrs, ...attrs }),
    );

  it('has its card and, under it, a player that loads nothing before it is played', () => {
    create(VOICE);

    expect(card()?.outerHTML).toBe(
      '<a data-type="file" href="https://example.com/ghi-am.m4a" download="Ghi âm.m4a" data-name="Ghi âm.m4a" data-size="12" data-format="m4a" target="_blank" rel="noopener noreferrer">Ghi âm.m4a</a>',
    );
    expect(card()?.nextElementSibling).toBe(player());
    expect([player()?.getAttribute('src'), player()?.controls, player()?.preload, player()?.ariaLabel]).toEqual([
      'https://example.com/ghi-am.m4a',
      true,
      'none',
      player()?.ariaLabel,
    ]);
    expect(player()?.getAttribute('aria-label')).toBe('Ghi âm.m4a');
    // Stored as any file is.
    expect(editor.getHTML()).not.toContain('audio');
  });

  it('is no more than a card for a file that does not play, or an address no page may load', () => {
    for (const attrs of [
      { ...VOICE, name: 'bảng.pdf', format: 'pdf' },
      { ...VOICE, src: 'javascript:alert(1)' },
      { ...VOICE, src: null },
    ]) {
      create(attrs);
      expect([attrs.src, player(), card()?.textContent]).toEqual([attrs.src, null, attrs.name]);
      editor.destroy();
      document.body.replaceChildren();
    }
    create(VOICE);
  });

  it('goes on playing as it is renamed, takes a new address, and goes once it is another kind of file', () => {
    create(VOICE);
    const before = player();
    const written = vi.spyOn(before!, 'setAttribute');
    set({ name: 'Ý tưởng.m4a' });
    expect(player()).toBe(before);
    // Its address, written again though the same, would start it over.
    expect(written.mock.calls).toEqual([['aria-label', 'Ý tưởng.m4a']]);
    expect([card()?.textContent, player()?.getAttribute('aria-label')]).toEqual(['Ý tưởng.m4a', 'Ý tưởng.m4a']);
    expect(editor.view.dom.querySelectorAll('.zre-audio > *')).toHaveLength(2);

    set({ src: 'https://example.com/khac.m4a' });
    expect(player()).toBe(before);
    expect(player()?.getAttribute('src')).toBe('https://example.com/khac.m4a');

    set({ name: 'bảng.pdf', format: 'pdf' });
    expect(player()).toBeNull();
    expect(window.HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it('goes on where it was stopped, on this device', () => {
    window.localStorage.clear();
    /** The player as the browser has it once it is loaded: ten minutes long. */
    const load = (): HTMLAudioElement => {
      const audio = Object.defineProperties(player()!, {
        readyState: { value: 1 },
        duration: { value: 600 },
        currentTime: { value: 0, writable: true },
      });
      audio.dispatchEvent(new Event('loadedmetadata'));

      return audio;
    };
    create(VOICE, window.localStorage);
    const first = load();
    expect(first.currentTime).toBe(0);
    first.currentTime = 100;
    // The note closes while it plays: its place is kept as its view goes.
    editor.destroy();
    first.currentTime = 200;
    first.dispatchEvent(new Event('pause'));

    create(VOICE, window.localStorage);
    expect(load().currentTime).toBe(100);
    editor.destroy();
    create(VOICE);
    expect(load().currentTime).toBe(0);
  });

  it('is selected by a tap on its card, and not by one on its player, which is the player’s own', () => {
    create(VOICE);
    const tap = (target: Element | null) =>
      target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    tap(player());
    expect(editor.state.selection).not.toBeInstanceOf(NodeSelection);
    tap(card());
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(7);
    expect(editor.view.dom.querySelector('.zre-audio')?.classList.contains('ProseMirror-selectednode')).toBe(true);
  });
});
