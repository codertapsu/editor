import type { TocEntry } from '@codertapsu/editor-render';
import { tocEntries } from '@codertapsu/editor-render';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';

import type { OutlineHeading } from '../models/outline-heading.model.js';

import { documentHeadings } from './contents.js';
import { toggleDetailsAt } from './details.js';
import { shownTab, showTab } from './tabs.js';

// What the outline does once opened: its entries, where the reader is, and
// going to a heading. Only its chunk (outline-chunk.ts) imports this, so it
// loads with the panel or the sheet, the first time one opens; useOutline
// keeps what it needs before that, the headings read from the document.

/**
 * The outline's entries: the headings as a table of contents lists them
 * (tocEntries, down to heading 3), nested under the last one above their
 * level, each keeping its place among all the headings. A table of contents
 * leaves out a heading with no text; the outline lists it under `untitled`,
 * since it is somewhere to go too.
 */
export function outlineEntries(headings: readonly OutlineHeading[], untitled: string): TocEntry[] {
  return tocEntries(
    headings.map(({ level, text }) => ({ level, text: text || untitled })),
    3,
  );
}

/**
 * The heading at `index` of documentHeadings, and what hides it: where it
 * starts, each section around it that is closed (where it starts), and each
 * tabs block around it with the tab it is in. A carousel's slides hold
 * pictures and paragraphs only, so no slide ever hides a heading. Null when
 * there is no such heading.
 */
export function headingPlace(
  doc: ProseMirrorNode,
  index: number,
): { pos: number; closed: number[]; tabs: { pos: number; index: number }[] } | null {
  const heading = documentHeadings(doc)[index];
  if (!heading) {
    return null;
  }
  const $heading = doc.resolve(heading.pos);
  const closed: number[] = [];
  const tabs: { pos: number; index: number }[] = [];
  for (let depth = 1; depth <= $heading.depth; depth += 1) {
    const node = $heading.node(depth);
    if (node.type.name === 'details' && node.attrs['open'] !== true) {
      closed.push($heading.before(depth));
    } else if (node.type.name === 'tabs') {
      tabs.push({ pos: $heading.before(depth), index: $heading.index(depth) });
    }
  }

  return { pos: heading.pos, closed, tabs };
}

/**
 * The heading the outline marks as where the reader is (its index among
 * `positions`, where each heading starts): with `caret`, the one the caret
 * is in; else the last one drawn above the top of the window. "Above" counts
 * from where the outline brings a heading, its scroll-margin-top, so one just
 * gone to is already passed. A heading hidden (in a closed section, a tab
 * not showing) is never the one. Null before the first.
 */
export function currentHeading(view: EditorView, positions: readonly number[], caret: boolean): number | null {
  if (caret) {
    const { $head } = view.state.selection;
    for (let depth = $head.depth; depth > 0; depth -= 1) {
      if ($head.node(depth).type.name === 'heading') {
        const index = positions.indexOf($head.before(depth));
        if (index >= 0) {
          return index;
        }
      }
    }
  }
  let current: number | null = null;
  let line: number | null = null;
  for (const [index, pos] of positions.entries()) {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement) || dom.getClientRects().length === 0) {
      continue;
    }
    // The same for every heading: read once.
    line ??= (Number.parseFloat(getComputedStyle(dom).scrollMarginTop) || 0) + 1;
    if (dom.getBoundingClientRect().top <= line) {
      current = index;
    }
  }

  return current;
}

/**
 * Goes to the heading at `index` of documentHeadings: brings it out of
 * whatever hides it, puts the caret at its start with `caret`, and scrolls it
 * to the top (useOutline says when the caret goes).
 *
 * A closed section around it opens as its own toggle opens it (written,
 * shared, one undo step). Without the caret, a tab not showing is chosen as
 * a tap on it would choose it, the selection left where it is (showTab),
 * unless the selection is in that same tabs block, which always shows the
 * selection's tab: the selection goes to the heading then, focus staying
 * where it is.
 */
export function goToHeading(editor: Editor, index: number, caret: boolean): void {
  const place = headingPlace(editor.state.doc, index);
  if (!place) {
    return;
  }
  // The sections open first, on their own: Tiptap's sections take a
  // selection that lands in content hidden on the screen to their title,
  // and the screen shows them open only once that transaction is drawn.
  // The selection after it adds no undo step: Undo closes them again.
  if (place.closed.length > 0) {
    const open = editor.chain();
    for (const section of place.closed) {
      open.command(({ state, dispatch }) => toggleDetailsAt(section, 'moved')(state, dispatch));
    }
    open.run();
  }
  const chain = editor.chain();
  if (caret) {
    // Focus inside the tap: on a phone, the keyboard comes back with it.
    chain.focus(place.pos + 1, { scrollIntoView: false });
  } else {
    for (const tab of place.tabs) {
      chain.command(({ state, dispatch }) => showTab(tab.pos, tab.index)(state, dispatch));
    }
  }
  chain.run();
  const hidden = place.tabs.some(({ pos, index: tab }) => {
    const tabs = editor.state.doc.nodeAt(pos);

    return tabs !== null && shownTab(editor.state, pos, tabs) !== tab;
  });
  if (hidden) {
    editor.commands.setTextSelection(place.pos + 1);
  }
  const heading = editor.view.nodeDOM(place.pos);
  if (heading instanceof HTMLElement) {
    heading.scrollIntoView?.({ block: 'start' });
  }
}
