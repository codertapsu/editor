import { type AnyConfig, type Editor, getExtensionField, getSchemaTypeByName, type JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import type { EditorShortcut } from '../models/editor-shortcut.model.js';
import type { MountedEditor } from '../models/mounted-editor.model.js';
import type { ShortcutMakes } from '../models/shortcut-makes.model.js';
import { mountEditor } from '../mount-editor.js';

import { chordParts } from './key-names.js';
import { ACTION_CHORDS, chordsFor } from './shortcut-keys.js';
import { EDITOR_SHORTCUTS, shortcutMatches, typedExample } from './shortcuts.js';

// The table of shortcuts describes the keymaps and input rules; it never
// binds anything. So it is checked against a note's editor, built with every
// extension a note has: what it lists is bound, does what it says, and the
// main bindings are all in it.

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [{ type: 'text', text: value }] : [] });
const heading = (value: string): JSONContent => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text: value }],
});

/** A chord as the keymaps compare them (normalizeKeyName): Mod as Ctrl, as off Apple's devices, a letter in lower case. */
const normal = (chord: string): string => {
  const { modifiers, key } = chordParts(chord, false);

  return [...['Ctrl', 'Alt', 'Shift', 'Meta'].filter((name) => modifiers.has(name)), key.toLowerCase()].join('-');
};

/** What `doc` holds of `makes` over `text`: the mark on exactly that text, or a node of the type that holds it. */
function holds(doc: ProseMirrorNode, makes: ShortcutMakes, text: string): boolean {
  let found = false;
  doc.descendants((node) => {
    if ('mark' in makes) {
      found ||= node.isText && node.text === text && node.marks.some((mark) => mark.type.name === makes.mark);
    } else if (
      node.type.name === makes.node &&
      Object.entries(makes.attrs ?? {}).every(([name, value]) => node.attrs[name] === value)
    ) {
      found ||= node.isLeaf || node.textContent === text;
    }

    return !found;
  });

  return found;
}

describe('the table of shortcuts', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null = null;
  const editor = (): Editor =>
    (element.querySelector('.ProseMirror') as unknown as { editor: Editor } | null)?.editor as Editor;

  /** Starts over with `content`, the caret at the start of its first text. */
  function start(...content: JSONContent[]): void {
    editor().commands.setContent({ type: 'doc', content });
    editor().commands.setTextSelection(1);
  }
  /** Presses a chord as the keymaps read it here (Mod is Ctrl off Apple's devices, as in jsdom): true if a keymap took it. */
  function press(chord: string): boolean {
    const { modifiers, key } = chordParts(chord, false);

    return !editor().view.dom.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: key === 'Space' ? ' ' : key,
        ctrlKey: modifiers.has('Ctrl'),
        altKey: modifiers.has('Alt'),
        shiftKey: modifiers.has('Shift'),
        metaKey: modifiers.has('Meta'),
        bubbles: true,
        cancelable: true,
      }),
    );
  }
  /** Types `value` a character at a time, as the browser hands typing to ProseMirror (handleTextInput): input rules run on it. */
  function type(value: string): void {
    for (const character of value) {
      const view = editor().view;
      const { from, to } = view.state.selection;
      const handled = view.someProp('handleTextInput', (handle) =>
        handle(view, from, to, character, () => view.state.tr.insertText(character, from, to)),
      );
      if (!handled) {
        view.dispatch(view.state.tr.insertText(character, from, to));
      }
    }
  }
  /** Each extension of the editor, with the chords its keymap binds (addKeyboardShortcuts), as the keymaps compare them. */
  function bindings(): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const extension of editor().extensionManager.extensions) {
      const context = {
        name: extension.name,
        options: extension.options as unknown,
        storage: (editor().extensionStorage as unknown as Record<string, unknown>)[extension.name],
        editor: editor(),
        type: getSchemaTypeByName(extension.name, editor().schema),
      };
      const shortcuts = getExtensionField<AnyConfig['addKeyboardShortcuts']>(
        extension,
        'addKeyboardShortcuts',
        context,
      );
      found.set(extension.name, Object.keys(shortcuts?.() ?? {}));
    }

    return found;
  }

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(async () => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = mountEditor(element, { defaultValue: { type: 'doc', content: [p()] }, profile: 'note' });
    await until(() => mounted?.handle != null);
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.replaceChildren();
  });

  it('lists each shortcut once, each with a name and a group', () => {
    const seen = EDITOR_SHORTCUTS.flatMap(({ action, keys }) => keys.map((key) => `${action} ${key}`));

    expect(new Set(seen).size).toBe(seen.length);
    // An action's shortcuts are named alike and grouped alike, so they share its row.
    for (const shortcut of EDITOR_SHORTCUTS) {
      const first = EDITOR_SHORTCUTS.find(({ action }) => action === shortcut.action);
      expect([shortcut.label, shortcut.group]).toEqual([first?.label, first?.group]);
    }
    // Typed shortcuts work with no physical keyboard; chords need one.
    expect(EDITOR_SHORTCUTS.filter(({ typed }) => typed).map(({ keys }) => keys[0])).toEqual([
      '**…**',
      '*…*',
      '~~…~~',
      '`…`',
      '==…==',
      '# ',
      '## ',
      '### ',
      '> ',
      '``` ',
      '---',
      '- ',
      '1. ',
      '[ ] ',
    ]);
  });

  it('binds every chord it lists in a keymap', () => {
    const bound = new Set([...bindings().values()].flat().map(normal));
    const chords = EDITOR_SHORTCUTS.filter(({ typed }) => !typed).flatMap(({ keys }) => keys);

    expect(chords.length).toBeGreaterThan(30);
    expect(chords.filter((chord) => !bound.has(normal(chord)))).toEqual([]);
  });

  it('lists the main bindings: the marks, the block types, alignment, Mod-Enter, moving blocks, Mod-K, undo and redo', () => {
    const byExtension = bindings();
    const listed = new Set(
      EDITOR_SHORTCUTS.filter(({ typed }) => !typed)
        .flatMap(({ keys }) => keys)
        .map(normal),
    );
    const main = [
      ...['bold', 'italic', 'underline', 'strike', 'code', 'highlight'],
      ...['paragraph', 'heading', 'blockquote', 'codeBlock', 'bulletList', 'orderedList', 'taskList', 'textAlign'],
      ...['zreLeaveBlock', 'zreBlockMoves', 'zraLinkShortcut', 'undoRedo'],
    ];
    const missing: string[] = [];
    for (const name of main) {
      // With Mod or Alt, on a key of the Latin keyboard (not undo's Cyrillic twin, Mod-я).
      const chords = (byExtension.get(name) ?? []).filter(
        (chord) => /(^|-)(Mod|Alt|Ctrl|Meta)-/.test(chord) && /^[\x20-\x7e]+$/.test(chord),
      );
      expect(chords.length, name).toBeGreaterThan(0);
      missing.push(...chords.filter((chord) => !listed.has(normal(chord))).map((chord) => `${name}: ${chord}`));
    }

    expect(missing).toEqual([]);
  });

  it('makes what it says of every typed shortcut, typed as its example', () => {
    const typed = EDITOR_SHORTCUTS.filter((shortcut): shortcut is EditorShortcut & { makes: ShortcutMakes } =>
      Boolean(shortcut.typed && shortcut.makes),
    );
    const wrong: string[] = [];
    for (const shortcut of typed) {
      const [text = '', english] = [shortcut.keys[0], shortcut.label[1]];
      const example = typedExample(text, english);
      // What the words read once the shortcut has done its work: nothing for a divider.
      const words = example === text && !text.endsWith(' ') ? '' : english;
      start(p());
      expect(holds(editor().state.doc, shortcut.makes, words), example).toBe(false);

      type(example);
      if (!holds(editor().state.doc, shortcut.makes, words) || editor().state.doc.textContent !== words) {
        wrong.push(`${example}: ${JSON.stringify(editor().getJSON().content)}`);
      }
    }

    expect(typed).toHaveLength(14);
    expect(wrong).toEqual([]);
  });

  it('makes what it says of every chord that says what it makes, pressed over the words', () => {
    const chords = EDITOR_SHORTCUTS.filter((shortcut): shortcut is EditorShortcut & { makes: ShortcutMakes } =>
      Boolean(!shortcut.typed && shortcut.makes),
    );
    const wrong: string[] = [];
    for (const shortcut of chords) {
      const [english, makes] = [shortcut.label[1], shortcut.makes];
      for (const chord of shortcut.keys) {
        // Text is made from a heading; anything else from text.
        start('node' in makes && makes.node === 'paragraph' && !makes.attrs ? heading(english) : p(english));
        editor().commands.setTextSelection({ from: 1, to: 1 + english.length });
        expect(holds(editor().state.doc, makes, english), chord).toBe(false);

        if (!press(chord) || !holds(editor().state.doc, makes, english)) {
          wrong.push(`${chord}: ${JSON.stringify(editor().getJSON().content)}`);
        }
      }
    }

    expect(chords.length).toBeGreaterThan(15);
    expect(wrong).toEqual([]);
  });

  it("gives a toolbar button its action's chords, and none to an action only typing does", () => {
    expect(chordsFor('bold')).toEqual(['Mod-b']);
    expect(chordsFor('redo')).toEqual(['Mod-Shift-z', 'Mod-y']);
    expect(chordsFor('heading-2')).toEqual(['Mod-Alt-2']);
    expect(chordsFor('divider')).toBeUndefined();
    expect(chordsFor('callout')).toBeUndefined();
    expect(chordsFor('toString')).toBeUndefined();
  });

  it('lists, as its chords, every chord the toolbar shows from the first load, and no other', () => {
    // The table takes its chords from ACTION_CHORDS, action by action: once each, every one of them.
    const listed = EDITOR_SHORTCUTS.filter(({ typed }) => !typed);
    expect(listed.map(({ action }) => action).sort()).toEqual([...ACTION_CHORDS.keys()].sort());
    for (const { action, keys } of listed) {
      expect(keys.length).toBeGreaterThan(0);
      expect(keys).toEqual(ACTION_CHORDS.get(action));
    }
  });

  it('finds a shortcut by its name or its keys, accents and case aside', () => {
    const named = (search: string, apple = false): string[] =>
      EDITOR_SHORTCUTS.filter((shortcut) => shortcutMatches(shortcut, shortcut.label[1], search, apple)).map(
        ({ action, keys }) => `${action} ${keys[0] ?? ''}`,
      );
    const vietnamese = EDITOR_SHORTCUTS.find(({ action }) => action === 'strike') as EditorShortcut;

    expect(shortcutMatches(vietnamese, 'Gạch ngang', 'GACH', false)).toBe(true);
    expect(shortcutMatches(vietnamese, 'Gạch ngang', 'gạch ngang', false)).toBe(true);
    expect(named('ctrl+b')).toEqual(['bold Mod-b', 'quote Mod-Shift-b']);
    expect(named('b CTRL')).toEqual(['bold Mod-b', 'quote Mod-Shift-b']);
    expect(named('Shift+Ctrl+Z')).toEqual(['redo Mod-Shift-z']);
    // On Apple's devices Mod is ⌘, named in any of the ways people write it.
    expect(named('cmd shift z', true)).toEqual(['redo Mod-Shift-z']);
    expect(named('⌘B', true)).toEqual(['bold Mod-b', 'quote Mod-Shift-b']);
    expect(named('ctrl b', true)).toEqual([]);
    expect(named('alt shift up')).toEqual(['move-up Alt-Shift-ArrowUp']);
    // A key alone, and what is typed.
    expect(named('return')).toEqual(['line-break Shift-Enter', 'leave-block Mod-Enter']);
    expect(named('tab')).toEqual(['indent Tab', 'outdent Shift-Tab', 'next-cell Tab', 'previous-cell Shift-Tab']);
    // By its name too: "enter" is in "Align center".
    expect(named('enter')).toEqual(['line-break Shift-Enter', 'align-center Mod-Shift-e', 'leave-block Mod-Enter']);
    expect(named('**')).toEqual(['bold **…**']);
    expect(named('#')).toEqual(['heading-1 # ', 'heading-2 ## ', 'heading-3 ### ']);
    expect(named('')).toHaveLength(EDITOR_SHORTCUTS.length);
  });

  it("makes a typed shortcut's example of its name", () => {
    expect(typedExample('**…**', 'In đậm')).toBe('**In đậm**');
    expect(typedExample('# ', 'Tiêu đề 1')).toBe('# Tiêu đề 1');
    expect(typedExample('---', 'Đường kẻ')).toBe('---');
  });
});
