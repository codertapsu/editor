import type { Editor } from '@tiptap/core';

import type { MentionCandidate } from './models/mention-candidate.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceItem } from './models/reference-item.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';

// Each test starts the modules afresh, so the list's code has not been asked for yet: it comes only
// when the test lets it, as over a slow network.

/** Waits on real timers: React commits, searches answer, the list's code comes. */
async function until(check: () => boolean, attempts = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === attempts) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const PEOPLE: MentionCandidate[] = [{ id: 'mai', name: 'Mai Võ' }];
const TASKS: ReferenceItem[] = [{ id: 't-1', label: 'Plan the launch' }];
const NOTES: ReferenceItem[] = [{ id: 'n-1', label: 'Plan for the week' }];

/** A provider that finds by part of a label. */
const finds = (items: readonly ReferenceItem[]): ReferenceProvider => ({
  search: (query) => Promise.resolve(items.filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))),
});

/** What the first option picks: the line's block, or the chip's id. */
const firstBlock = (editor: Editor) => editor.state.doc.firstChild?.type.name;
const chipId = (editor: Editor) => {
  let id: unknown = null;
  editor.state.doc.descendants((node) => {
    if (id === null && node.type.name === 'mention') {
      id = node.attrs['id'];
    }
  });

  return id;
};

/** Each trigger as typed, the list it opens, and what Enter picks there. */
const TRIGGERS = [
  { typed: '/quote', list: 'Blocks', picked: (editor: Editor) => firstBlock(editor) === 'blockquote' },
  { typed: '@ma', list: 'Mention someone', picked: (editor: Editor) => chipId(editor) === 'mai' },
  { typed: '#plan', list: 'Link a task', picked: (editor: Editor) => chipId(editor) === 't-1' },
  { typed: '[[plan', list: 'Link a note', picked: (editor: Editor) => chipId(editor) === 'n-1' },
];

describe('a suggestion list whose code comes after its trigger', () => {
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
    vi.doUnmock('./mobile/suggestion-list.js');
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const list = () => document.querySelector('[role="listbox"]');
  const lines = () => editorOf().state.doc.children.map((block) => block.textContent);
  const press = (key: string) =>
    editorOf().view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  /** Mounts from fresh modules and focuses the editor, which asks for the list's code: it comes on `release`. */
  async function mountWhileListLoads() {
    vi.resetModules();
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const code = { asked: 0, loaded: false };
    vi.doMock('./mobile/suggestion-list.js', async (importOriginal) => {
      code.asked += 1;
      await held;
      const chunk = await importOriginal();
      code.loaded = true;

      return chunk;
    });
    const fresh = await import('./mount-editor.js');
    mounted = fresh.mountEditor(element, {
      host: { references: { task: finds(TASKS), note: finds(NOTES) } },
      profile: 'note',
      mentions: { initialData: PEOPLE },
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    editorOf().commands.focus('end');
    await until(() => code.asked === 1);

    return { release, code };
  }

  it('is one load for the page, forgotten when it fails, so the next ask loads it again', async () => {
    vi.resetModules();
    let asked = 0;
    vi.doMock('./mobile/suggestion-list.js', async (importOriginal) => {
      asked += 1;
      if (asked === 1) {
        throw new Error('offline');
      }

      return importOriginal();
    });
    const { loadSuggestionList } = await import('./editor/suggestion-menu.js');

    const first = loadSuggestionList();
    expect(loadSuggestionList()).toBe(first);
    await expect(first).rejects.toThrow();

    const again = loadSuggestionList();
    expect(again).not.toBe(first);
    await expect(again).resolves.toHaveProperty('SuggestionList');
    expect(loadSuggestionList()).toBe(again);
    expect(asked).toBe(2);
  });

  it.each(TRIGGERS)(
    'opens the list "$typed" asked for as its code comes, which then takes the keys',
    async (trigger) => {
      const { release } = await mountWhileListLoads();
      editorOf().commands.insertContent(trigger.typed);
      // Long enough for a search to answer: still no list, and nothing names one.
      await pause(300);
      expect(list()).toBeNull();
      expect(editorOf().view.dom.hasAttribute('aria-controls')).toBe(false);

      release();
      await until(() => list()?.getAttribute('aria-label') === trigger.list);
      expect(editorOf().view.dom.getAttribute('aria-controls')).toBe(list()?.id);

      press('Enter');
      await until(() => list() === null);
      expect(trigger.picked(editorOf())).toBe(true);
      expect(lines()).not.toContain(trigger.typed);
    },
  );

  it.each(TRIGGERS)(
    'leaves Enter to the editor for "$typed" once the code is in, until this editor draws its list',
    async (trigger) => {
      const { release } = await mountWhileListLoads();
      const { loadSuggestionList } = await import('./editor/suggestion-menu.js');
      editorOf().commands.insertContent(trigger.typed);
      await pause(300);

      // The code comes. This editor draws its list in a render of its own, which comes after it.
      release();
      await loadSuggestionList();
      expect(list()).toBeNull();
      expect(editorOf().view.dom.hasAttribute('aria-controls')).toBe(false);
      press('Enter');

      // A new line, the text as typed: no "/" command ran, and no chip went in.
      expect(lines()).toEqual([trigger.typed, '']);
      expect(firstBlock(editorOf())).toBe('paragraph');
      expect(chipId(editorOf())).toBeNull();
      await pause(50);
      expect(list()).toBeNull();
    },
  );

  it('leaves Enter to a second editor that has yet to draw its own list, the code in from the first', async () => {
    vi.resetModules();
    const { mountEditor } = await import('./mount-editor.js');
    const { loadSuggestionList } = await import('./editor/suggestion-menu.js');
    const second = document.body.appendChild(document.createElement('div'));
    const props = { profile: 'note' as const, defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] } };
    mounted = mountEditor(element, props);
    const other = mountEditor(second, props);
    try {
      await until(() => mounted?.handle != null && other.handle != null);
      // The first editor takes focus: the list's code comes for the page, and it draws its list.
      editorOf().commands.focus('end');
      await loadSuggestionList();
      await pause(50);

      // The second's trigger opens its menu, then it takes focus. It draws its list in a render of its own once
      // focused, and how soon that render comes is React's to say: under load, before a few microtasks are out.
      // So Enter comes in the turn right after the focus, which what draws the list always waits behind.
      const editor = (second.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
      editor.commands.insertContent('/quote');
      await pause(50);
      const focused = new Promise<void>((resolve) => {
        editor.view.dom.addEventListener('focus', () => resolve(), { once: true });
      });
      editor.commands.focus('end');
      await focused;
      expect(second.ownerDocument.querySelectorAll('[role="listbox"]')).toHaveLength(0);
      expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

      // A new line, the text as typed: no "/" command ran from a list not drawn here.
      expect(editor.state.doc.children.map((block) => block.textContent)).toEqual(['/quote', '']);
      expect(editor.state.doc.firstChild?.type.name).toBe('paragraph');
    } finally {
      other.destroy();
    }
  });

  it.each(TRIGGERS)('leaves "$typed" text as typed when it closes before its code comes', async (trigger) => {
    const { release, code } = await mountWhileListLoads();
    editorOf().commands.insertContent(trigger.typed);
    await pause(300);

    // Enter before the code comes is the editor's: a new line, which closes the trigger.
    press('Enter');
    expect(lines()).toEqual([trigger.typed, '']);

    release();
    await until(() => code.loaded);
    await pause(50);
    expect(list()).toBeNull();
    expect(editorOf().view.dom.hasAttribute('aria-controls')).toBe(false);

    // Nothing is left half open: the trigger typed again opens its list at once, and Escape closes it.
    editorOf().commands.insertContent(trigger.typed);
    await until(() => list()?.getAttribute('aria-label') === trigger.list);
    press('Escape');
    await until(() => list() === null);
    expect(lines()).toEqual([trigger.typed, trigger.typed]);
  });
});
