import { type ChainedCommands, Extension, type JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { type Command, type EditorState, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { fill } from '@codertapsu/editor-render';
import type { TabsViewOptions } from '../models/tabs-view-options.model.js';

import { insertBlock } from './insert-block.js';
import { caretAfter } from './leave-block.js';

/** The tab the selection is in (the innermost), its tabs block, and its place among them. */
export function tabAt(state: EditorState): {
  tabs: { node: ProseMirrorNode; pos: number };
  tab: { node: ProseMirrorNode; pos: number };
  index: number;
} | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 1; depth -= 1) {
    if ($from.node(depth).type.name === 'tab' && $from.node(depth - 1).type.name === 'tabs') {
      return {
        tabs: { node: $from.node(depth - 1), pos: $from.before(depth - 1) },
        tab: { node: $from.node(depth), pos: $from.before(depth) },
        index: $from.index(depth - 1),
      };
    }
  }

  return null;
}

/** A code group: tabs whose every panel is one code block. */
export function isCodeGroup(tabs: ProseMirrorNode): boolean {
  let code = tabs.type.name === 'tabs' && tabs.childCount > 0;
  tabs.forEach((tab) => {
    code &&= tab.childCount === 2 && tab.child(1).type.name === 'codeBlock';
  });

  return code;
}

/** The tab chosen in each tabs block (by where it starts), mapped through every change: local, never stored. */
const tabsKey = new PluginKey<{ chosen: ReadonlyMap<number, number>; decorations: DecorationSet }>('zreTabs');

/** A transaction's tabs to show without the selection going there (showTab): where each block starts, and which tab. */
interface ShowTabs {
  show: readonly (readonly [number, number])[];
}

/** The tab shown in the tabs block at `tabsPos`, given the tabs chosen so far (shownTab). */
function shownIn(
  state: EditorState,
  tabsPos: number,
  tabs: ProseMirrorNode,
  chosen: ReadonlyMap<number, number>,
): number {
  const { $from } = state.selection;
  if ($from.pos > tabsPos && $from.pos < tabsPos + tabs.nodeSize) {
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.before(depth) === tabsPos) {
        return $from.index(depth);
      }
    }
  }

  return Math.max(0, Math.min(chosen.get(tabsPos) ?? 0, tabs.childCount - 1));
}

/**
 * The tab a tabs block shows: the one holding the selection, so nothing
 * ever hides the caret (an arrow key that moves it into a panel shows that
 * panel); else the one last chosen here; else the first.
 */
export function shownTab(state: EditorState, tabsPos: number, tabs: ProseMirrorNode): number {
  return shownIn(state, tabsPos, tabs, tabsKey.getState(state)?.chosen ?? new Map());
}

/**
 * Chooses the tab at `index` of the tabs block at `tabsPos` as if it had
 * been picked there, the selection left where it is: what the outline does
 * to bring out a heading while the person is not editing, so that no caret
 * moves. Local, as every choice of tab is: nothing is written. A tabs block
 * that holds the selection still shows the selection's tab (shownTab), and
 * in a chain each call adds to the transaction's choices.
 */
export function showTab(tabsPos: number, index: number): Command {
  return (state, dispatch) => {
    const tabs = state.doc.nodeAt(tabsPos);
    if (tabs?.type.name !== 'tabs' || index < 0 || index >= tabs.childCount) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr;
      const shown = (tr.getMeta(tabsKey) as ShowTabs | undefined)?.show ?? [];
      dispatch(tr.setMeta(tabsKey, { show: [...shown, [tabsPos, index]] } satisfies ShowTabs));
    }

    return true;
  };
}

/**
 * The view of every tabs block, as decorations only (no node view, nothing
 * written): the shown tab marked (zre-tab--active), its panel under the row
 * of titles, the others' panels hidden; a code group marked (zre-tabs--code);
 * an untitled tab named by its number, as the read view names it ("Thẻ 2"),
 * the caret's own too. The name is an attribute of its own (data-tab-name),
 * worked out with the document it is drawn with: the placeholders' plugin
 * writes data-placeholder on the line holding the caret, and works it out
 * while the editor still holds the document before the change.
 * Which tab shows is this editor's own, so two people can each be on their
 * own tab; it follows the caret, and stays where it was when the caret
 * leaves.
 */
function createTabsPlugin(names: () => { tab: string }): Plugin {
  const decorate = (state: EditorState, chosen: ReadonlyMap<number, number>): DecorationSet => {
    const decorations: Decoration[] = [];
    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'tabs') {
        return !node.isTextblock;
      }
      const shown = shownIn(state, pos, node, chosen);
      if (isCodeGroup(node)) {
        decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'zre-tabs--code' }));
      }
      node.forEach((tab, offset, index) => {
        const tabPos = pos + 1 + offset;
        if (index === shown) {
          decorations.push(Decoration.node(tabPos, tabPos + tab.nodeSize, { class: 'zre-tab--active' }));
        }
        const title = tab.firstChild;
        if (title?.type.name === 'tabTitle' && title.content.size === 0) {
          decorations.push(
            Decoration.node(tabPos + 1, tabPos + 1 + title.nodeSize, {
              class: 'zre-tab-title--empty',
              'data-tab-name': fill(names().tab, { number: index + 1 }),
            }),
          );
        }
      });

      return true;
    });

    return DecorationSet.create(state.doc, decorations);
  };

  return new Plugin({
    key: tabsKey,
    state: {
      init: (_config, state) => ({ chosen: new Map<number, number>(), decorations: decorate(state, new Map()) }),
      apply: (tr, value, _old, state) => {
        const chosen = new Map<number, number>();
        for (const [pos, index] of value.chosen) {
          const mapped = tr.mapping.mapResult(pos, 1);
          if (!mapped.deleted) {
            chosen.set(mapped.pos, index);
          }
        }
        // Tabs chosen without the selection (showTab), in the transaction's document.
        for (const [pos, index] of (tr.getMeta(tabsKey) as ShowTabs | undefined)?.show ?? []) {
          chosen.set(pos, index);
        }
        // Every tabs block around the selection now shows the tab holding it.
        const { $from } = state.selection;
        for (let depth = $from.depth; depth > 0; depth -= 1) {
          if ($from.node(depth).type.name === 'tabs') {
            chosen.set($from.before(depth), $from.index(depth));
          }
        }

        return { chosen, decorations: decorate(state, chosen) };
      },
    },
    props: {
      decorations: (state) => tabsKey.getState(state)?.decorations ?? DecorationSet.empty,
    },
  });
}

/** The tabs' view (createTabsPlugin's decorations): which tab shows, code groups, untitled tabs' names. */
export const TabsView = Extension.create<TabsViewOptions>({
  name: 'zreTabsView',

  addOptions() {
    return { names: () => ({ tab: 'Tab {{ number }}' }) };
  },

  addProseMirrorPlugins() {
    return [createTabsPlugin(this.options.names)];
  },
});

/** Two tabs, untitled, each over an empty line, or an empty code block for a code group. */
function newTabs(code: boolean): JSONContent {
  const panel: JSONContent = code ? { type: 'codeBlock' } : { type: 'paragraph' };

  return {
    type: 'tabs',
    content: [
      { type: 'tab', content: [{ type: 'tabTitle' }, panel] },
      { type: 'tab', content: [{ type: 'tabTitle' }, panel] },
    ],
  };
}

/**
 * Tabs, or a code group (tabs of code), where the caret is, the first tab's
 * title ready to write: one undo step. As the "+" sheet's and "/"'s other
 * blocks, they take an empty line's place, else go after the line.
 */
export function insertTabs(chain: ChainedCommands, code: boolean): ChainedCommands {
  return insertBlock(chain, newTabs(code), (tr, pos) => tr.setSelection(TextSelection.create(tr.doc, pos + 3)));
}

/** A new tab like this one's kind: an empty line, or in a code group an empty code block in its language. */
function newTab(schema: Schema, tabs: ProseMirrorNode, current: ProseMirrorNode): ProseMirrorNode | null {
  const { tab, tabTitle, paragraph, codeBlock } = schema.nodes;
  if (!tab || !tabTitle || !paragraph || !codeBlock) {
    return null;
  }
  const panel = isCodeGroup(tabs)
    ? codeBlock.create({ language: current.child(1).attrs['language'] ?? null })
    : paragraph.create();

  return tab.create(null, [tabTitle.create(), panel]);
}

/** A new tab after this one, shown, the caret in its title: one undo step. */
export const addTab: Command = (state, dispatch) => {
  const at = tabAt(state);
  const fresh = at ? newTab(state.schema, at.tabs.node, at.tab.node) : null;
  if (!at || !fresh) {
    return false;
  }
  if (dispatch) {
    const pos = at.tab.pos + at.tab.node.nodeSize;
    const tr = state.tr.insert(pos, fresh);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
  }

  return true;
};

/**
 * A new tab after the last of the tabs at `tabsPos`, of the last one's kind,
 * shown, the caret in its title: one undo step. The "＋" tab after the row of
 * titles runs it (AddButtons).
 */
export function addLastTab(tabsPos: number): Command {
  return (state, dispatch) => {
    const tabs = state.doc.nodeAt(tabsPos);
    const last = tabs?.type.name === 'tabs' ? tabs.lastChild : null;
    const fresh = tabs && last ? newTab(state.schema, tabs, last) : null;
    if (!tabs || !fresh) {
      return false;
    }
    if (dispatch) {
      const pos = tabsPos + tabs.nodeSize - 1;
      const tr = state.tr.insert(pos, fresh);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
    }

    return true;
  };
}

/**
 * Moves the tab before (-1) or after (1) its neighbour in the row: one undo
 * step. As steps and blocks move, the neighbour goes around it, so the tab's
 * own positions only shift: the selection, undo and a collaborator's caret
 * keep their place. False at either end: the button's "can it move" check.
 */
export const moveTab =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    const at = tabAt(state);
    const neighbour = at ? at.tabs.node.maybeChild(at.index + direction) : null;
    if (!at || !neighbour) {
      return false;
    }
    if (dispatch) {
      const start = at.tab.pos;
      const end = start + at.tab.node.nodeSize;
      const tr = state.tr;
      if (direction === -1) {
        tr.insert(end, neighbour).delete(start - neighbour.nodeSize, start);
      } else {
        tr.delete(end, end + neighbour.nodeSize).insert(start, neighbour);
      }
      dispatch(tr.scrollIntoView());
    }

    return true;
  };

/**
 * Deletes the tab, the caret going to the title of the one now in its place
 * (the next, else the one before), which shows. The only tab takes the
 * whole block with it, a line in its place. One undo step.
 */
export const deleteTab: Command = (state, dispatch) => {
  const at = tabAt(state);
  const paragraph = state.schema.nodes['paragraph'];
  if (!at || !paragraph) {
    return false;
  }
  if (dispatch) {
    if (at.tabs.node.childCount === 1) {
      const tr = state.tr.replaceWith(at.tabs.pos, at.tabs.pos + at.tabs.node.nodeSize, paragraph.create());
      dispatch(tr.setSelection(TextSelection.create(tr.doc, at.tabs.pos + 1)).scrollIntoView());

      return true;
    }
    const tr = state.tr.delete(at.tab.pos, at.tab.pos + at.tab.node.nodeSize);
    const index = Math.min(at.index, at.tabs.node.childCount - 2);
    let pos = at.tabs.pos + 1;
    for (let i = 0; i < index; i += 1) {
      pos += tr.doc.nodeAt(pos)?.nodeSize ?? 0;
    }
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
  }

  return true;
};

/**
 * Enter in tabs:
 * - in a title, it goes to the tab's panel: its empty first line (or a code
 *   group's code), else a new first line; in the middle of a title, the rest
 *   of it goes down with it (in a code group the title, a file's name,
 *   stays whole);
 * - on an empty last line of a panel, it leaves the block for a line just
 *   after it;
 * - in a code group's code, Enter on two empty last lines leaves the block
 *   too, where a lone code block would leave the code: a line in the panel
 *   would make the group plain tabs.
 * Anything else is the editor's own Enter.
 */
export const tabsEnter: Command = (state, dispatch) => {
  const { selection } = state;
  const at = tabAt(state);
  if (!at || !selection.empty) {
    return false;
  }
  const { $from } = selection;
  const { tab, tabs } = at;
  const code = isCodeGroup(tabs.node);

  if ($from.parent.type.name === 'tabTitle') {
    const titleEnd = tab.pos + 1 + (tab.node.firstChild?.nodeSize ?? 0);
    const first = tab.node.maybeChild(1);
    const atEnd = $from.parentOffset === $from.parent.content.size;
    if (code || (atEnd && first?.type.name === 'paragraph' && first.content.size === 0)) {
      dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, titleEnd + 1)).scrollIntoView());

      return true;
    }
    const paragraph = state.schema.nodes['paragraph'];
    if (!paragraph) {
      return false;
    }
    if (atEnd) {
      const tr = state.tr.insert(titleEnd, paragraph.create());
      dispatch?.(tr.setSelection(TextSelection.create(tr.doc, titleEnd + 1)).scrollIntoView());

      return true;
    }
    const tr = state.tr.split($from.pos, 1, [{ type: paragraph }]);
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2)).scrollIntoView());

    return true;
  }

  if (code && $from.parent.type.name === 'codeBlock' && $from.node(-1) === tab.node) {
    const text = $from.parent.textContent;
    if ($from.parentOffset === $from.parent.content.size && text.endsWith('\n\n')) {
      const tr = state.tr.delete($from.pos - 2, $from.pos);
      const left = caretAfter(tr, tabs.pos);
      if (left) {
        dispatch?.(left);
      }

      return Boolean(left);
    }

    return false;
  }

  const emptyLastLine =
    $from.parent.type.name === 'paragraph' &&
    $from.parent.content.size === 0 &&
    $from.node(-1) === tab.node &&
    $from.index(-1) === tab.node.childCount - 1;
  if (emptyLastLine) {
    // The empty line goes, unless it is the panel's only one.
    const tr = tab.node.childCount > 2 ? state.tr.delete($from.before(), $from.after()) : state.tr;
    const left = caretAfter(tr, tabs.pos);
    if (left) {
      dispatch?.(left);
    }

    return Boolean(left);
  }

  return false;
};

/**
 * ArrowDown at the end of a code group's code goes on past the group: a
 * lone code block would make a line after itself there, in the panel, and
 * the group would turn into plain tabs.
 */
export const tabsArrowDown: Command = (state, dispatch) => {
  const { selection } = state;
  const at = tabAt(state);
  const { $from } = selection;
  if (
    !at ||
    !selection.empty ||
    !isCodeGroup(at.tabs.node) ||
    $from.parent.type.name !== 'codeBlock' ||
    $from.parentOffset !== $from.parent.content.size
  ) {
    return false;
  }
  const after = at.tabs.pos + at.tabs.node.nodeSize;
  const next = state.doc.resolve(after).nodeAfter;
  const tr = next ? state.tr.setSelection(Selection.near(state.doc.resolve(after))) : caretAfter(state.tr, at.tabs.pos);
  if (tr) {
    dispatch?.(tr.scrollIntoView());
  }

  return Boolean(tr);
};

/**
 * Enter and ArrowDown in tabs (tabsEnter, tabsArrowDown). Its place in the
 * editor's extensions puts it after the suggestion lists, which keep their
 * Enter, and before the lists', code's and Tiptap's own.
 */
export const TabKeys = Extension.create({
  name: 'zreTabKeys',

  addKeyboardShortcuts() {
    const run = (command: Command) => () =>
      this.editor.commands.command(({ state, dispatch }) => command(state, dispatch));

    return { Enter: run(tabsEnter), ArrowDown: run(tabsArrowDown) };
  },
});

/**
 * The tab the caret is in, as the dock shows it: whether it can move left or
 * right, and whether its block is a code group (named so in the dock, as in
 * the "+" sheet). Null outside tabs.
 */
export function tabState(
  state: EditorState,
): { canMoveLeft: boolean; canMoveRight: boolean; codeGroup: boolean } | null {
  const at = tabAt(state);

  return at
    ? { canMoveLeft: moveTab(-1)(state), canMoveRight: moveTab(1)(state), codeGroup: isCodeGroup(at.tabs.node) }
    : null;
}
