import { Extension } from '@tiptap/core';
import { keydownHandler } from '@tiptap/pm/keymap';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, type EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

import { shownTab } from './tabs.js';

/**
 * The blocks a key goes into from the line next to them. ProseMirror's own
 * Backspace or Delete there selects a tabs, steps or details block whole, or
 * a table's last cell; on a phone, unseen, the next letter typed or the next
 * Backspace then replaces it all. A carousel has its own rule (carouselDelete).
 */
const BLOCKS: ReadonlySet<string> = new Set(['tabs', 'steps', 'details', 'table']);

/**
 * Where a caret goes into `node`, at `pos`: the end of the last line a reader
 * sees in it (`end`), or the start of the first. A closed section shows its
 * title alone, and tabs show one tab, the shown one: the caret goes there,
 * never into what they hide, so it opens neither. Null when nothing there
 * takes a caret (a picture, a divider).
 */
export function visibleLine(state: EditorState, pos: number, node: ProseMirrorNode, end: boolean): number | null {
  if (node.isTextblock) {
    return end ? pos + 1 + node.content.size : pos + 1;
  }
  if (node.isAtom) {
    return null;
  }
  const shown = node.type.name === 'tabs' ? shownTab(state, pos, node) : -1;
  const closed = node.type.name === 'details' && node.attrs['open'] !== true;
  const children: { node: ProseMirrorNode; pos: number }[] = [];
  node.forEach((child, offset, index) => {
    if ((shown < 0 || index === shown) && (!closed || index === 0)) {
      children.push({ node: child, pos: pos + 1 + offset });
    }
  });
  if (end) {
    children.reverse();
  }
  for (const child of children) {
    const found = visibleLine(state, child.pos, child.node, end);
    if (found !== null) {
      return found;
    }
  }

  return null;
}

/**
 * Backspace (-1) at the start of the line just after a tabs, steps, details
 * or table block, or Delete (1) at the end of the line just before one: the
 * caret goes into it, to the end of its last line in view or the start of
 * its first, as into a carousel's slide. Selection only: an empty line there
 * goes first, as ProseMirror's own Backspace takes it, and nothing else
 * changes. Not from code, whose own keys clear it first. Any other press is
 * the editor's own.
 */
export const intoBlock =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    const { selection } = state;
    const { $from } = selection;
    const line = $from.parent;
    if (
      !(selection instanceof TextSelection) ||
      !selection.empty ||
      !line.isTextblock ||
      line.type.spec.code ||
      $from.parentOffset !== (direction < 0 ? 0 : line.content.size)
    ) {
      return false;
    }
    const linePos = $from.before();
    const lineEnd = $from.after();
    const block = direction < 0 ? state.doc.resolve(linePos).nodeBefore : state.doc.resolve(lineEnd).nodeAfter;
    if (!block || !BLOCKS.has(block.type.name)) {
      return false;
    }
    const target = visibleLine(state, direction < 0 ? linePos - block.nodeSize : lineEnd, block, direction < 0);
    if (target === null) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr;
      const $line = state.doc.resolve(linePos);
      if (line.content.size === 0 && $line.parent.canReplace($line.index(), $line.index() + 1)) {
        tr.delete(linePos, lineEnd);
      }
      dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(target))).scrollIntoView());
    }

    return true;
  };

/** An input rule just applied, which Tiptap's Backspace takes back first ("# " back to text). */
function inputRuleUndoable(state: EditorState): boolean {
  return state.plugins.some((plugin) => Boolean(plugin.spec['isInputRules']) && Boolean(plugin.getState(state)));
}

/** Backspace into the block before the line, unless Tiptap's own takes back an input rule first. */
const backward: Command = (state, dispatch) => !inputRuleUndoable(state) && intoBlock(-1)(state, dispatch);
const forward: Command = intoBlock(1);

/** The presses Tiptap's own Backspace and Delete answer, as the carousel's keys take them. */
const intoBlockKeydown = keydownHandler({
  Backspace: backward,
  'Mod-Backspace': backward,
  'Shift-Backspace': backward,
  Delete: forward,
  'Mod-Delete': forward,
});

/**
 * Backspace and Delete next to a tabs, steps, details or table block
 * (intoBlock), on every platform, as a carousel's. Never while a keyboard
 * composes, the key part of a word (Telex's), and never in place of
 * Tiptap's taking back an input rule. ProseMirror's own key events after a
 * composition (a plain Event) pass through, as through its keymaps. Its
 * place in the editor's extensions, beside the carousel's keys, puts it
 * before the table's and Tiptap's own.
 */
export const IntoBlockKeys = Extension.create({
  name: 'zreIntoBlockKeys',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreIntoBlockKeys'),
        props: {
          handleKeyDown: (view, event) => !event.isComposing && !view.composing && intoBlockKeydown(view, event),
        },
      }),
    ];
  },
});
