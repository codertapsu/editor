import type { Editor } from '@tiptap/core';

import type { MentionCandidate } from './models/mention-candidate.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceItem } from './models/reference-item.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import { mountEditor } from './mount-editor.js';

// The list's own chunk cannot be had (offline, say): importing it fails, each time it is asked for.
const tries = vi.hoisted(() => ({ count: 0 }));
vi.mock('./mobile/suggestion-list.js', () => {
  tries.count += 1;
  throw new Error('offline');
});

/** Waits on real timers: React commits, the import fails, searches answer. */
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

describe('a suggestion list whose code cannot load', () => {
  let mounted: MountedEditor | null = null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  it.each(['Hỏi /quote', 'Hỏi @ma', 'Hỏi #plan', 'Hỏi [[plan'])(
    'shows no list for "%s", leaves Enter to the editor, and is asked for again as the list opens',
    async (typed) => {
      const element = document.body.appendChild(document.createElement('div'));
      mounted = mountEditor(element, {
        host: { references: { task: finds(TASKS), note: finds(NOTES) } },
        profile: 'note',
        mentions: { initialData: PEOPLE },
        defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
      });
      await until(() => mounted?.handle != null);
      const editor = (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
      const before = tries.count;
      editor.commands.focus('end');
      await until(() => tries.count === before + 1);
      editor.commands.insertContent(typed);

      // The list that opened asked for its code again, in vain; "@" asked first, for its days.
      await until(() => tries.count === before + (typed.includes('@') ? 3 : 2));
      await pause(50);
      expect(document.querySelector('[role="listbox"]')).toBeNull();
      expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
      expect(editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false);
      editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

      // A new line, the text as typed: nothing was picked.
      expect(editor.state.doc.children.map((block) => block.textContent)).toEqual([typed, '']);
    },
  );

  it('lists no days for "@mai" with no one to mention: it stays as typed, and the next "@" asks again', async () => {
    const element = document.body.appendChild(document.createElement('div'));
    // Days alone: no people, so only the days could open a list for "@mai".
    mounted = mountEditor(element, {
      profile: 'note',
      defaultValue: { type: 'doc', content: [{ type: 'paragraph' }] },
    });
    await until(() => mounted?.handle != null);
    const editor = (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    const before = tries.count;
    editor.commands.focus('end');
    await until(() => tries.count === before + 1);
    editor.commands.insertContent('Hẹn @mai');

    // "@" asked for the list's code, which reads its days, in vain: no days, so no list opened to ask again.
    await until(() => tries.count === before + 2);
    await pause(50);
    expect(tries.count).toBe(before + 2);
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
    expect(editor.view.dom.hasAttribute('aria-activedescendant')).toBe(false);
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    // A new line, "@mai" plain text as typed: no chip.
    const chips: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'mention') {
        chips.push(String(node.attrs['id']));
      }
    });
    expect(chips).toEqual([]);
    expect(editor.state.doc.children.map((block) => block.textContent)).toEqual(['Hẹn @mai', '']);

    // The next "@" asks for it again.
    editor.commands.insertContent('@');
    await until(() => tries.count === before + 3);
    await pause(50);
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(editor.view.dom.hasAttribute('aria-controls')).toBe(false);
  });
});
