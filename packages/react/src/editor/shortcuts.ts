import type { EditorShortcut } from '../models/editor-shortcut.model.js';
import type { ShortcutGroup } from '../models/shortcut-group.model.js';
import type { ShortcutMakes } from '../models/shortcut-makes.model.js';

import { chordParts } from './key-names.js';
import { fold } from './mention-options.js';
import { chordsFor } from './shortcut-keys.js';

// The table and the search: only the shortcuts' chunk (shortcuts-chunk.ts)
// imports this, so it loads with the list of shortcuts or the typing tips,
// the first time one opens. The chords themselves are in shortcut-keys.ts,
// which the toolbar's buttons read from the first load.

type Label = readonly [key: string, english: string];

/** The groups, in the order the list of shortcuts shows them, each with its heading. */
export const SHORTCUT_GROUPS: readonly { group: ShortcutGroup; label: Label }[] = [
  { group: 'text', label: ['rich-editor.shortcuts-text', 'Text'] },
  { group: 'blocks', label: ['rich-editor.shortcuts-blocks', 'Blocks'] },
  { group: 'lists', label: ['rich-editor.shortcuts-lists', 'Lists'] },
  { group: 'moving', label: ['rich-editor.shortcuts-moving', 'Moving around'] },
  { group: 'links', label: ['rich-editor.shortcuts-links', 'Links'] },
  { group: 'tables', label: ['rich-editor.shortcuts-tables', 'Tables'] },
];

/** An action's chords (ACTION_CHORDS): they need a physical keyboard. */
const chord = (group: ShortcutGroup, action: string, label: Label, makes?: ShortcutMakes): EditorShortcut => ({
  action,
  keys: chordsFor(action) ?? [],
  label,
  group,
  typed: false,
  makes,
});

/** Typed as it is written: any keyboard types it, a phone's too. */
const typing = (
  group: ShortcutGroup,
  action: string,
  text: string,
  label: Label,
  makes: ShortcutMakes,
): EditorShortcut => ({
  action,
  keys: [text],
  label,
  group,
  typed: true,
  makes,
});

const heading = (level: number): ShortcutMakes => ({ node: 'heading', attrs: { level } });
const aligned = (textAlign: string): ShortcutMakes => ({ node: 'paragraph', attrs: { textAlign } });

/**
 * Every shortcut of the editor, once each, with what it does: the list of
 * shortcuts (Mod-/, or More with a mouse) shows them all, and the typing tips
 * (More, by touch) the typed ones. An action's chords come first, as
 * ACTION_CHORDS has them, and the typed shortcut for the same action after.
 *
 * The keymaps and input rules are the extensions' own (Tiptap's StarterKit,
 * the marks, lists, tables and alignment, and this package's blocks.ts,
 * leave-block.ts and link.ts): this only describes them, so shortcuts.spec.ts
 * builds a note's editor and checks it against them. Every chord here is
 * bound in a keymap, every typed shortcut and every chord that says what it
 * makes (`makes`) does that when pressed or typed, and the main bindings
 * (the marks, the block types, alignment, leaving and moving blocks, links,
 * undo and redo) are all here.
 */
export const EDITOR_SHORTCUTS: readonly EditorShortcut[] = [
  chord('text', 'bold', ['rich-editor.bold', 'Bold'], { mark: 'bold' }),
  typing('text', 'bold', '**…**', ['rich-editor.bold', 'Bold'], { mark: 'bold' }),
  chord('text', 'italic', ['rich-editor.italic', 'Italic'], { mark: 'italic' }),
  typing('text', 'italic', '*…*', ['rich-editor.italic', 'Italic'], { mark: 'italic' }),
  chord('text', 'underline', ['rich-editor.underline', 'Underline'], { mark: 'underline' }),
  chord('text', 'strike', ['rich-editor.strike', 'Strikethrough'], { mark: 'strike' }),
  typing('text', 'strike', '~~…~~', ['rich-editor.strike', 'Strikethrough'], { mark: 'strike' }),
  chord('text', 'code', ['rich-editor.inline-code', 'Inline code'], { mark: 'code' }),
  typing('text', 'code', '`…`', ['rich-editor.inline-code', 'Inline code'], { mark: 'code' }),
  chord('text', 'highlight', ['rich-editor.color-set-highlight', 'Highlight'], { mark: 'highlight' }),
  typing('text', 'highlight', '==…==', ['rich-editor.color-set-highlight', 'Highlight'], { mark: 'highlight' }),
  chord('text', 'line-break', ['rich-editor.shortcut-line-break', 'Line break']),
  chord('text', 'undo', ['rich-editor.undo', 'Undo']),
  chord('text', 'redo', ['rich-editor.redo', 'Redo']),

  chord('blocks', 'paragraph', ['rich-editor.paragraph', 'Text'], { node: 'paragraph' }),
  chord('blocks', 'heading-1', ['rich-editor.heading-1', 'Heading 1'], heading(1)),
  typing('blocks', 'heading-1', '# ', ['rich-editor.heading-1', 'Heading 1'], heading(1)),
  chord('blocks', 'heading-2', ['rich-editor.heading-2', 'Heading 2'], heading(2)),
  typing('blocks', 'heading-2', '## ', ['rich-editor.heading-2', 'Heading 2'], heading(2)),
  chord('blocks', 'heading-3', ['rich-editor.heading-3', 'Heading 3'], heading(3)),
  typing('blocks', 'heading-3', '### ', ['rich-editor.heading-3', 'Heading 3'], heading(3)),
  chord('blocks', 'quote', ['rich-editor.quote', 'Quote'], { node: 'blockquote' }),
  typing('blocks', 'quote', '> ', ['rich-editor.quote', 'Quote'], { node: 'blockquote' }),
  chord('blocks', 'code-block', ['rich-editor.code-block', 'Code block'], { node: 'codeBlock' }),
  typing('blocks', 'code-block', '``` ', ['rich-editor.code-block', 'Code block'], { node: 'codeBlock' }),
  typing('blocks', 'divider', '---', ['rich-editor.insert-divider', 'Divider'], { node: 'horizontalRule' }),
  chord('blocks', 'align-left', ['rich-editor.align-left', 'Align left'], aligned('left')),
  chord('blocks', 'align-center', ['rich-editor.align-center', 'Align center'], aligned('center')),
  chord('blocks', 'align-right', ['rich-editor.align-right', 'Align right'], aligned('right')),
  chord('blocks', 'align-justify', ['rich-editor.align-justify', 'Justify'], aligned('justify')),

  chord('lists', 'bullet-list', ['rich-editor.bullet-list', 'Bulleted list'], { node: 'bulletList' }),
  typing('lists', 'bullet-list', '- ', ['rich-editor.bullet-list', 'Bulleted list'], { node: 'bulletList' }),
  chord('lists', 'numbered-list', ['rich-editor.numbered-list', 'Numbered list'], { node: 'orderedList' }),
  typing('lists', 'numbered-list', '1. ', ['rich-editor.numbered-list', 'Numbered list'], { node: 'orderedList' }),
  chord('lists', 'todo-list', ['rich-editor.todo-list', 'To-do list'], { node: 'taskList' }),
  typing('lists', 'todo-list', '[ ] ', ['rich-editor.todo-list', 'To-do list'], { node: 'taskList' }),
  // A list item's, as the dock's Indent and Outdent are in a list.
  chord('lists', 'indent', ['rich-editor.indent', 'Indent']),
  chord('lists', 'outdent', ['rich-editor.outdent', 'Outdent']),

  chord('moving', 'move-up', ['rich-editor.block-move-up', 'Move block up']),
  chord('moving', 'move-down', ['rich-editor.block-move-down', 'Move block down']),
  // Out of steps, tabs, an image slider or code, to a line after it. Anywhere else, a line break.
  chord('moving', 'leave-block', ['rich-editor.shortcut-leave-block', 'Leave the block']),

  chord('links', 'link', ['rich-editor.link', 'Link']),

  // From the last cell, Tab adds a row.
  chord('tables', 'next-cell', ['rich-editor.shortcut-next-cell', 'Next cell']),
  chord('tables', 'previous-cell', ['rich-editor.shortcut-previous-cell', 'Previous cell']),
];

/**
 * A typed shortcut's example, made from its name, which then reads as it
 * turns out: around a mark's words ('**Bold**'), after a block's text and
 * its space ('# Heading 1'), or the text alone where nothing follows ('---').
 */
export function typedExample(text: string, label: string): string {
  if (text.includes('…')) {
    return text.replace('…', label);
  }

  return text.endsWith(' ') ? `${text}${label}` : text;
}

/** A modifier as a search may name it, to its name in chordParts. */
const MODIFIER_WORDS: Readonly<Record<string, string>> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  '⌃': 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  '⌥': 'Alt',
  shift: 'Shift',
  '⇧': 'Shift',
  cmd: 'Meta',
  command: 'Meta',
  meta: 'Meta',
  '⌘': 'Meta',
};

/** A key as a search may name it: its own name, folded, and its other names ("up", "↑" for ArrowUp). */
function keyWords(key: string): string[] {
  const name = key.toLowerCase();
  const others: Readonly<Record<string, readonly string[]>> = {
    arrowup: ['up', '↑'],
    arrowdown: ['down', '↓'],
    enter: ['return', '↩'],
    tab: ['⇥'],
  };

  return [name, ...(others[name] ?? [])];
}

/**
 * Whether a search finds a shortcut, accents and case aside: by its name
 * ("gach" finds "Gạch ngang"), by what is typed ("**"), or by its keys,
 * named in any order and as either platform names them ("ctrl b",
 * "Shift+Cmd+Z", "⌘B"). A search that names a modifier finds the chords
 * with every modifier it names, and the key it names, if it names one.
 */
export function shortcutMatches(shortcut: EditorShortcut, name: string, search: string, apple: boolean): boolean {
  const wanted = fold(search).trim();
  if (!wanted) {
    return true;
  }
  const words = wanted
    .replace(/[⌃⌥⇧⌘]/g, ' $& ')
    .split(/[\s+]+/)
    .filter(Boolean);
  const modifiers = words.flatMap((word) => MODIFIER_WORDS[word] ?? []);
  if (modifiers.length === 0) {
    // By its name, by what is typed, or by a key named alone ("tab", "enter").
    return (
      fold(name).includes(wanted) ||
      shortcut.keys.some((keys) =>
        shortcut.typed ? keys.includes(wanted) : keyWords(chordParts(keys, apple).key).includes(wanted),
      )
    );
  }
  const key = words.filter((word) => !MODIFIER_WORDS[word]).at(-1);

  return (
    !shortcut.typed &&
    shortcut.keys.some((keys) => {
      const parts = chordParts(keys, apple);

      return (
        modifiers.every((modifier) => parts.modifiers.has(modifier)) &&
        (key === undefined || keyWords(parts.key).some((word) => word.startsWith(key)))
      );
    })
  );
}
