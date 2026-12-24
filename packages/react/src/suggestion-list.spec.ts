import type { Editor, JSONContent } from '@tiptap/core';

import type { MentionCandidate } from './models/mention-candidate.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the list's code loads. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const PEOPLE: MentionCandidate[] = [
  { id: 'mai', name: 'Mai Võ' },
  { id: 'an', name: 'An Trần' },
];

describe('the suggestion list, drawn from a chunk of its own', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const list = () => document.querySelector('[role="listbox"]');
  const enter = () =>
    editorOf().view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  it('loads as the editor first takes focus, and draws the list "@" opens, which Enter picks from', async () => {
    mounted = mountEditor(element, {
      profile: 'note',
      mentions: { initialData: PEOPLE },
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    editor.commands.focus('end');
    editor.commands.insertContent('Hỏi @ma');
    await until(() => list()?.querySelector('[role="option"]')?.textContent === 'VMai Võ');

    expect(list()?.getAttribute('aria-label')).toBe('Mention someone');
    expect(editor.view.dom.getAttribute('aria-controls')).toBe(list()?.id);
    enter();
    await until(() => list() === null);

    const line = (editor.getJSON().content?.[0]?.content ?? []) as JSONContent[];
    expect(line[1]).toEqual({ type: 'mention', attrs: { id: 'mai', label: 'Mai Võ', kind: 'user' } });
    expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
  });

  it('draws who a person is under their name, where the host says it', async () => {
    mounted = mountEditor(element, {
      profile: 'comment',
      mentions: {
        initialData: [
          { id: 'me', name: 'Lan Vũ', detail: 'Bạn' },
          { id: 'mai', name: 'Mai Võ', avatar: 'https://example.com/mai.png', detail: 'Bạn bè' },
          { id: 'an', name: 'An Trần' },
        ],
      },
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    editorOf().commands.focus('end');
    editorOf().commands.insertContent('@');
    await until(() => list() !== null);

    const lines = Array.from(list()!.querySelectorAll('[role="option"]'), (option) => [
      option.querySelector('.zre-suggest__name')?.textContent,
      option.querySelector('.zre-suggest__detail')?.textContent ?? null,
    ]);
    expect(lines).toEqual([
      ['Lan Vũ', 'Bạn'],
      ['Mai Võ', 'Bạn bè'],
      ['An Trần', null],
    ]);
  });

  it('says that "#" could not search in place of a list, to the eye and to a screen reader', async () => {
    const search = vi.fn().mockRejectedValue(new Error('offline'));
    mounted = mountEditor(element, {
      profile: 'note',
      host: { references: { task: { search } } },
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    // There, and empty, as the editor is: a status that comes with its words may go unheard.
    const status = element.querySelector('.zre > .zre-visually-hidden[role="status"]');
    expect(status?.textContent).toBe('');

    editor.commands.focus('end');
    editor.commands.insertContent('#abc');
    const failed = "Couldn't search right now. Check your connection.";
    await until(() => document.querySelector('.zre-suggest')?.textContent === failed);
    expect(element.contains(status)).toBe(true);
    expect(status?.textContent).toBe(failed);
    // Said once, and no list of choices for the text to point at.
    expect(document.querySelector('.zre-suggest')?.getAttribute('aria-hidden')).toBe('true');
    expect(list()).toBeNull();
    expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
    expect(editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false);

    // Enter is the editor's: a new line, and the text as typed.
    enter();
    expect(editor.getJSON().content).toHaveLength(2);
    expect(editor.getText()).toContain('#abc');
    await until(() => document.querySelector('.zre-suggest') === null);
    expect(status?.textContent).toBe('');

    // Not said to someone who has gone on to something else before the search failed.
    editor.view.dom.blur();
    editor.commands.insertContent('#xyz');
    await until(() => search.mock.calls.length === 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.querySelector('.zre-suggest')).toBeNull();
    expect(status?.textContent).toBe('');
  });

  it('gives Enter back to the editor once its list hides, even with its menu open again', async () => {
    mounted = mountEditor(element, {
      profile: 'note',
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    const editor = editorOf();
    editor.commands.focus('end');
    editor.commands.insertContent('/quot');
    await until(() => list()?.getAttribute('aria-label') === 'Blocks');
    expect(editor.view.dom.getAttribute('aria-controls')).toBe(list()?.id);

    // The editor loses focus: its list hides.
    editor.view.dom.blur();
    await until(() => list() === null);
    // A change while it has no focus opens the trigger's menu again, with no list drawn for it.
    editor.commands.insertContent('e');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(list()).toBeNull();
    expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
    enter();

    // A new line, the text as typed: no "/" command ran from the list once drawn.
    expect(editor.state.doc.children.map((block) => block.textContent)).toEqual(['/quote', '']);
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
  });

  it('gives Enter back to the editor on a phone once Back takes the keyboard down, its menu open again', async () => {
    // A finger, and a keyboard that shrinks the visual viewport (iOS, Chrome on Android).
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }));
    const viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('innerHeight', 800);
    const keyboard = (up: boolean) => {
      viewport.height = up ? 500 : 800;
      viewport.dispatchEvent(new Event('resize'));
    };
    try {
      mounted = mountEditor(element, {
        profile: 'note',
        mentions: { initialData: PEOPLE },
        defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
      });
      await until(() => mounted?.handle != null);
      const editor = editorOf();
      editor.commands.focus('end');
      keyboard(true);
      editor.commands.insertContent('Hỏi @ma');
      await until(() => list()?.getAttribute('aria-label') === 'Mention someone');
      expect(editor.view.dom.getAttribute('aria-controls')).toBe(list()?.id);

      // Back: the keyboard goes down, the editor keeps its focus, and the list goes with the keyboard.
      keyboard(false);
      await until(() => list() === null);
      expect(editor.view.dom).toBe(document.activeElement);
      // A change with the keyboard down (a host's dictation, say) opens the menu again: no list is drawn for it.
      editor.commands.insertContent('i');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(list()).toBeNull();
      expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
      enter();

      // A new line, the text as typed: nobody was mentioned from the hidden list.
      expect(editor.state.doc.children.map((block) => block.textContent)).toEqual(['Hỏi @mai', '']);
      expect(editor.getJSON().content?.[0]?.content).toEqual([{ type: 'text', text: 'Hỏi @mai' }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
