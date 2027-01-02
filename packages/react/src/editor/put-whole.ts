import { Extension } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode, type ResolvedPos, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey, Selection, type Transaction } from '@tiptap/pm/state';

/** The lines that name a part of a block: that part's own content comes right after. */
const TITLES: ReadonlySet<string> = new Set(['tabTitle', 'stepTitle', 'detailsSummary']);
/** The blocks that are a line of words, which can join another line. */
const LINES: ReadonlySet<string> = new Set(['paragraph', 'heading']);

/**
 * The line of words `slice` begins with, and what comes after it: its first
 * block, or the line inside it that was copied from its middle on (an item
 * of a list, a quote's). Null when it begins with anything else, a table
 * copied from the middle of a cell among it: that stays whole.
 */
function firstLine(slice: Slice): { line: ProseMirrorNode; rest: Slice } | null {
  const path: ProseMirrorNode[] = [];
  let node = slice.content.firstChild;
  while (node) {
    path.push(node);
    node = path.length < slice.openStart && !node.type.spec.isolating ? node.firstChild : null;
  }
  let depth = path.findIndex((each) => each.isTextblock);
  const line = path[depth];
  if (!line || !LINES.has(line.type.name)) {
    return null;
  }
  // What holds nothing but the line goes with it.
  while (depth > 0 && path[depth - 1]?.childCount === 1) {
    depth -= 1;
  }
  const rest = slice.content.cut(depth + (path[depth]?.nodeSize ?? 0));

  return { line, rest: rest.size > 0 ? new Slice(rest, depth, slice.openEnd) : Slice.empty };
}

/** Where what a title cannot hold goes: to the start of what it names; after a closed section, as Enter goes there. */
function underTitle($title: ResolvedPos): number {
  const after = $title.after();
  if ($title.parent.type.name !== 'detailsSummary') {
    return after;
  }

  return $title.node(-1).attrs['open'] === true ? after + 1 : $title.after(-1);
}

/** After the block `$pos` is in at `depth`, or after one further out, where `blocks` may stand. */
function afterBlock($pos: ResolvedPos, depth: number, blocks: Fragment): number {
  for (let level = depth; level > 0; level -= 1) {
    const at = $pos.index(level - 1) + 1;
    if ($pos.node(level - 1).canReplace(at, at, blocks)) {
      return $pos.after(level);
    }
  }

  return $pos.after(depth);
}

/** How deep the image slider is that both ends are in and that may not hold all of `blocks` as slides; 0 for none. */
function sliderDepth($from: ResolvedPos, $to: ResolvedPos, blocks: Fragment): number {
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth -= 1) {
    const slider = $from.node(depth);
    if (slider.type.name === 'carousel') {
      return slider.type.contentMatch.matchFragment(blocks) ? 0 : depth;
    }
  }

  return 0;
}

/**
 * Puts blocks in place of `from` to `to` where ProseMirror's own replace
 * loses what does not fit there, or takes the block around apart (its
 * versions differ): in a title (a tab's, a step's, a collapsible section's),
 * one line, and in an image slider, whose slides are pictures and lines of
 * text. A first line's words join the title, and the rest goes under it
 * (underTitle). Of a single line, the words join a slide's too; with any
 * other block that may not be a slide, all go after the slider, which stays
 * whole. The caret goes to their end, and that is what this returns: null
 * where nothing was done, since the replace loses nothing there.
 */
export function putWhole(tr: Transaction, from: number, to: number, slice: Slice): number | null {
  const { content } = slice;
  const first = content.firstChild;
  const $from = tr.doc.resolve(from);
  const $to = tr.doc.resolve(to);
  const title = TITLES.has($from.parent.type.name) && $from.sameParent($to);
  const slider = title ? 0 : sliderDepth($from, $to, content);
  if (!first?.isBlock || (!title && slider === 0)) {
    return null;
  }
  const begun = $from.parent.isTextblock ? firstLine(slice) : null;
  const joined = begun && (title || begun.rest.size === 0) ? begun : null;
  const rest = joined ? joined.rest : slice;
  const under = title ? underTitle($from) : afterBlock($from, slider, content);
  const start = tr.steps.length;
  // What goes in further down first: it moves nothing above it.
  if (rest.size > 0) {
    tr.replace(under, under, rest);
  }
  if (joined) {
    tr.replace(from, to, new Slice(Fragment.from(joined.line), 1, 1));
  } else if ($from.parent.isTextblock) {
    tr.delete(from, to);
  }
  const end = tr.mapping.slice(start).map(rest.size > 0 ? under : to, 1);
  tr.setSelection(Selection.near(tr.doc.resolve(end), -1));

  return end;
}

/** A paste into a title or an image slider loses nothing, and takes neither apart (putWhole). After every other rule for pastes. */
export const WholePaste = Extension.create({
  name: 'zreWholePaste',
  priority: 1,

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreWholePaste'),
        props: {
          handlePaste: (view, _event, slice) => {
            const { tr, selection } = view.state;
            if (putWhole(tr, selection.from, selection.to, slice) === null) {
              return false;
            }
            // As ProseMirror marks a paste of its own.
            view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));

            return true;
          },
        },
      }),
    ];
  },
});
