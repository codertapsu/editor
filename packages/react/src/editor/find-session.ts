import { chipAsText, findAll } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode, ResolvedPos } from '@tiptap/pm/model';
import { type EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

import { offSlide, showSlide } from './carousel.js';
import { wordsShown } from './chip-view.js';
import { drawFindHighlights, findHighlights } from './find.js';
import { shownTab } from './tabs.js';
import { isSyncChange } from './y-keys.js';

/**
 * While this person changes the document, the matches are found again at
 * most this often, with every change made meanwhile: typing in a long note
 * never waits for it. A collaborator's change is looked at once. Whatever
 * acts on the matches finds them again first if the document changed since.
 */
export const FIND_DELAY_MS = 150;

/**
 * At most this many matches are highlighted at once: those around the
 * current one. Each one drawn costs as much again as the note is long, so a
 * word found ten thousand times in a long note would hold the page for
 * seconds. The count still counts every match, and Next and Previous go
 * through them all, the highlights moving on with the current one.
 */
export const FIND_DRAWN = 500;

/** What is looked for: the text, and how strictly (editor-core's findAll). */
export interface FindQuery {
  text: string;
  /** Upper and lower case differ: "viet" no longer finds "Viet". */
  matchCase: boolean;
  /** Accents count: "viet" no longer finds "Việt". */
  matchAccents: boolean;
}

/** A match, as positions in the document. */
export interface FindMatch {
  from: number;
  to: number;
  /** It has words of a chip, the whole of which it takes: Replace passes over it. */
  chip?: true;
}

/**
 * What the find bar shows: the text looked for, how many matches, which one
 * is current (-1: none), and how many of them Replace may change.
 */
export interface FindResult {
  text: string;
  count: number;
  current: number;
  replaceable: number;
}

/** Where on the screen a match is in view: between the bar and the far edge, in CSS pixels from the top. */
export interface FindBand {
  top: number;
  bottom: number;
}

/** A line break as find reads it: one character no query holds, so nothing matches across it. */
const ATOM = '\uFFFC';
const MATCH = 'zre-find-match';
const CURRENT = 'zre-find-match zre-find-match--current';

/** A match's highlight. */
const highlightOf = (match: FindMatch): Decoration => Decoration.inline(match.from, match.to, { class: MATCH });

/** The current match's highlight, over its other one: only these two change as Next goes on. */
const currentOf = (match: FindMatch): Decoration =>
  Decoration.inline(match.from, match.to, { class: CURRENT }, { current: true });

/** The words a chip says (wordsShown). */
type ChipReader = (chip: ProseMirrorNode) => string;

const storedWords: ChipReader = (chip) => chipAsText(chip.attrs);

/** Where a chip's words stand in a block's text, and how much of the block's content the chip takes. */
interface ChipSpan {
  from: number;
  to: number;
  size: number;
}

/**
 * A text block's text as find reads it: its text nodes' text, a chip as the
 * words it says, and any other inline node (a line break) as one ATOM for
 * each position it takes.
 */
function blockText(block: ProseMirrorNode, words: ChipReader): { text: string; chips: ChipSpan[] } {
  let text = '';
  const chips: ChipSpan[] = [];
  block.forEach((child) => {
    if (child.type.name === 'mention') {
      const from = text.length;
      text += words(child);
      chips.push({ from, to: text.length, size: child.nodeSize });
    } else {
      text += child.isText ? (child.text ?? '') : ATOM.repeat(child.nodeSize);
    }
  });

  return { text, chips };
}

/**
 * Where an index in a block's text is in its content, as a match's start or
 * its end. Within a chip's words there is no place: the start is before the
 * chip and the end after it, so that a match takes the whole chip.
 */
function placeIn(chips: readonly ChipSpan[], index: number, end: boolean): number {
  // How much longer the text is than the content it says, up to here.
  let longer = 0;
  for (const { from, to, size } of chips) {
    if (end ? index <= from : index < from) {
      break;
    }
    if (end ? index <= to : index < to) {
      return from - longer + (end ? size : 0);
    }
    longer += to - from - size;
  }

  return index - longer;
}

/**
 * Each text block's matches for a query, from the block's content start: a
 * node never changes in place, but what a chip in it says may (`text`).
 */
const found = new WeakMap<ProseMirrorNode, { key: string; text: string | null; matches: readonly FindMatch[] }>();

const keyOf = (query: FindQuery): string => `${Number(query.matchCase)}${Number(query.matchAccents)}${query.text}`;

function blockMatches(block: ProseMirrorNode, query: FindQuery, key: string, words: ChipReader): readonly FindMatch[] {
  const known = found.get(block);
  if (known?.key === key && known.text === null) {
    return known.matches;
  }
  const { text, chips } = blockText(block, words);
  if (known?.key === key && known.text === text) {
    return known.matches;
  }
  const matches: FindMatch[] = [];
  let after = 0;
  for (const match of findAll(text, query.text, { matchCase: query.matchCase, matchAccents: query.matchAccents })) {
    if (text.slice(match.from, match.to).includes(ATOM)) {
      continue;
    }
    const from = placeIn(chips, match.from, false);
    // Found again in the words of a chip a match took already: once is enough.
    if (from < after) {
      continue;
    }
    after = placeIn(chips, match.to, true);
    const chip = chips.some((span) => match.from < span.to && match.to > span.from);
    matches.push({ from, to: after, ...(chip ? { chip } : {}) });
  }
  found.set(block, { key, text: chips.length > 0 ? text : null, matches });

  return matches;
}

/**
 * Every match of `query` in `doc`, in order, as editor-core's findAll finds
 * them in each text block's text: by default "viet" finds "Việt" and "VIỆT".
 * A chip is read as the words it says (`words`), and a match in them takes
 * the whole chip. A match never runs from one block into the next, nor
 * across a line break, which reads as one character no query holds. A block
 * unchanged since the last search is not searched again.
 */
export function findMatches(doc: ProseMirrorNode, query: FindQuery, words: ChipReader = storedWords): FindMatch[] {
  const matches: FindMatch[] = [];
  if (query.text === '') {
    return matches;
  }
  const key = keyOf(query);
  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return true;
    }
    for (const match of blockMatches(node, query, key, words)) {
      matches.push({ ...match, from: pos + 1 + match.from, to: pos + 1 + match.to });
    }

    return false;
  });

  return matches;
}

/** The selection's text, to look for: some text in one block, with no chip or line break in it; else null. */
export function selectedText(state: EditorState): string | null {
  const { selection, doc } = state;
  if (!(selection instanceof TextSelection) || selection.empty || !selection.$from.sameParent(selection.$to)) {
    return null;
  }
  const text = doc.textBetween(selection.from, selection.to, undefined, ATOM);

  return text.includes(ATOM) ? null : text;
}

/** The toggle of the section around `$pos` at `depth`, if `$pos` is in its content (hidden while it is closed). */
function sectionToggle(view: EditorView, $pos: ResolvedPos, depth: number): HTMLButtonElement | null {
  if ($pos.node(depth).type.name !== 'details' || $pos.node(depth + 1).type.name !== 'detailsContent') {
    return null;
  }
  const section = view.nodeDOM($pos.before(depth));

  return section instanceof HTMLElement
    ? section.querySelector<HTMLButtonElement>(':scope > button.zre-details__toggle')
    : null;
}

const closed = (toggle: HTMLButtonElement | null): toggle is HTMLButtonElement =>
  toggle?.getAttribute('aria-expanded') === 'false';

/**
 * Whether `pos` is hidden: in a closed section's content, in a tab not shown
 * (its title shows), or on a slide its carousel was swiped away from.
 */
function hiddenAt(view: EditorView, pos: number): boolean {
  const { state } = view;
  const $pos = state.doc.resolve(pos);
  for (let depth = 1; depth < $pos.depth; depth += 1) {
    if (closed(sectionToggle(view, $pos, depth))) {
      return true;
    }
    if (
      $pos.node(depth).type.name === 'tab' &&
      $pos.index(depth) > 0 &&
      shownTab(state, $pos.before(depth - 1), $pos.node(depth - 1)) !== $pos.index(depth - 1)
    ) {
      return true;
    }
  }

  return offSlide(view, pos);
}

/**
 * Opens the closed sections around `pos`. In an editor that takes edits, as
 * one change of their `open`, stored and shared as a press on a toggle is, so
 * a collaborator sees them open too; but as no step of anyone's Undo, which
 * after a Replace takes back the replacement first. In one that takes none,
 * as a press on each toggle there does, outermost first: on this screen only.
 */
function openSectionsAround(view: EditorView, pos: number): void {
  const $pos = view.state.doc.resolve(pos);
  const { tr } = view.state;
  for (let depth = 1; depth < $pos.depth; depth += 1) {
    // Looked up again each time: a section opened above may draw anew.
    const toggle = sectionToggle(view, $pos, depth);
    if (!closed(toggle)) {
      continue;
    }
    if (view.editable) {
      tr.setNodeMarkup($pos.before(depth), undefined, { ...$pos.node(depth).attrs, open: true });
    } else {
      toggle.click();
    }
  }
  if (tr.docChanged) {
    // Yjs's undo manager (y-tiptap) leaves it out too.
    view.dispatch(tr.setMeta('addToHistory', false));
  }
}

/** How much room is kept around a match scrolled into view, where there is as much, in CSS pixels. */
const ROOM = 24;

/**
 * Scrolls `element` by `delta` along `axis`, at once: how far it moved,
 * which its ends may cut short. A box that scrolls smoothly
 * (`scroll-behavior: smooth`) would only start to move, and read back at
 * once it would not have moved yet, so the boxes around it and the page
 * would scroll the whole way as well: its own behaviour is set aside for
 * this one call, and put back.
 */
function scrollAlong(element: Element, axis: 'scrollLeft' | 'scrollTop', delta: number): number {
  const before = element[axis];
  if (!(element instanceof HTMLElement) || getComputedStyle(element).scrollBehavior !== 'smooth') {
    element[axis] = before + delta;

    return element[axis] - before;
  }
  const { style } = element;
  const value = style.getPropertyValue('scroll-behavior');
  const priority = style.getPropertyPriority('scroll-behavior');
  style.setProperty('scroll-behavior', 'auto', 'important');
  element[axis] = before + delta;
  const moved = element[axis] - before;
  if (value === '') {
    style.removeProperty('scroll-behavior');
  } else {
    style.setProperty('scroll-behavior', value, priority);
  }

  return moved;
}

/** Where a match is on the screen, in CSS pixels: its start's line, top to bottom, and from its start to its end across. */
interface MatchPlace {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Where `match` is on the screen; null where it is not drawn. */
function placeOf(view: EditorView, match: FindMatch): MatchPlace | null {
  try {
    const start = view.coordsAtPos(match.from, 1);
    const end = view.coordsAtPos(match.to, -1);

    return start.top === 0 && start.bottom === 0
      ? null
      : {
          top: start.top,
          bottom: start.bottom,
          left: Math.min(start.left, end.left),
          right: Math.max(start.right, end.right),
        };
  } catch {
    return null;
  }
}

/**
 * The boxes between `pos` and the editor that scroll sideways and have more
 * to show, innermost first: a wide table's wrapper, a code block's long
 * lines. Not a strip that snaps, a carousel's: showSlide shows its slides
 * whole, and any other scroll of it would snap back.
 */
function sidewaysBoxes(view: EditorView, pos: number): HTMLElement[] {
  let node: Node;
  try {
    node = view.domAtPos(pos).node;
  } catch {
    return [];
  }
  const boxes: HTMLElement[] = [];
  if (!view.dom.contains(node)) {
    return boxes;
  }
  for (
    let element = node instanceof HTMLElement ? node : node.parentElement;
    element && element !== view.dom;
    element = element.parentElement
  ) {
    const style = getComputedStyle(element);
    if (
      /auto|scroll|overlay/.test(style.overflowX) &&
      element.scrollWidth > element.clientWidth &&
      (style.scrollSnapType || 'none') === 'none'
    ) {
      boxes.push(element);
    }
  }

  return boxes;
}

/** Where a box shows its content across the screen: inside its border, its scrollbar left out. */
function viewAcross(element: HTMLElement): { from: number; to: number } {
  const from = element.getBoundingClientRect().left + element.clientLeft;

  return { from, to: from + element.clientWidth };
}

/**
 * Whether `match` is out of the view of a box it is in that scrolls
 * sideways, a wide table's scrolled away from it: not shown, though it was
 * gone to. In view is as much of it as a box can show: all of it, or, wider
 * than the box, its start.
 */
function aside(view: EditorView, match: FindMatch): boolean {
  const boxes = sidewaysBoxes(view, match.from);
  const spot = boxes.length > 0 ? placeOf(view, match) : null;

  return (
    spot !== null &&
    boxes.some((element) => {
      const { from, to } = viewAcross(element);

      return spot.left < from - 1 || (spot.right - spot.left > to - from ? spot.left >= to : spot.right > to + 1);
    })
  );
}

/**
 * Scrolls the page, and any box the editor scrolls in, so that `match` is in
 * `band` with some room around it. A box shows only part of its content, so
 * within it the band is the part of it the box shows: a match below the
 * visible bottom of a dialog's body is scrolled up into it, though the screen
 * goes on below. Sideways first, in the boxes it is in that scroll so (a wide
 * table's), so that all of it shows, or the start of one wider than the box.
 * Each box, and the page, scrolls at once, also where it scrolls smoothly.
 * ProseMirror scrolls only to a selection that is in the page's own (DOM)
 * selection, which the find bar's field holds. Nothing moves for a match
 * with no box (one that is not drawn).
 */
function scrollIntoBand(view: EditorView, match: FindMatch, band: FindBand): void {
  const spot = placeOf(view, match);
  if (!spot) {
    return;
  }
  let { top, bottom, left, right } = spot;
  for (const element of sidewaysBoxes(view, match.from)) {
    const { from, to } = viewAcross(element);
    const wide = right - left > to - from;
    // As much room on either side as there is: none beside one wider than the box.
    const room = Math.max(Math.min(ROOM, (to - from - (right - left)) / 2), 0);
    const delta = wide || left < from + room ? left - from - room : right > to - room ? right - to + room : 0;
    if (delta !== 0) {
      const moved = scrollAlong(element, 'scrollLeft', delta);
      left -= moved;
      right -= moved;
    }
  }
  // How far to scroll for the match to be between `from` and `to`, with room around it.
  const needed = (from: number, to: number) =>
    top < from + ROOM ? top - from - ROOM : bottom > to - ROOM ? bottom - to + ROOM : 0;
  for (let element = view.dom.parentElement; element; element = element.parentElement) {
    if (element === document.body || element === document.documentElement) {
      break;
    }
    if (
      !/auto|scroll|overlay/.test(getComputedStyle(element).overflowY) ||
      element.scrollHeight <= element.clientHeight
    ) {
      continue;
    }
    const shown = element.getBoundingClientRect().top + element.clientTop;
    const from = Math.max(band.top, shown);
    const to = Math.min(band.bottom, shown + element.clientHeight);
    // A box out of the band altogether: into its own view, and the page brings it into the band.
    const delta = from < to ? needed(from, to) : needed(shown, shown + element.clientHeight);
    if (delta === 0) {
      continue;
    }
    const moved = scrollAlong(element, 'scrollTop', delta);
    top -= moved;
    bottom -= moved;
  }
  const page = document.scrollingElement;
  const delta = needed(band.top, band.bottom);
  if (page && delta !== 0) {
    scrollAlong(page, 'scrollTop', delta);
  }
}

/**
 * Where `match` is after `tr`: moved with the text, or where the change began
 * (from = to) when the change took it whole. A collaborator's change comes as
 * the whole document replaced, which maps nothing: then the documents are
 * compared, and a match before or after what differs keeps its place.
 */
function follow(match: FindMatch, tr: Transaction): FindMatch {
  const from = tr.mapping.mapResult(match.from, 1);
  const to = tr.mapping.mapResult(match.to, -1);
  if (!from.deletedAcross && !to.deletedAcross) {
    return { from: from.pos, to: Math.max(from.pos, to.pos) };
  }
  const start = tr.before.content.findDiffStart(tr.doc.content);
  if (start === null || match.to <= start) {
    return match;
  }
  const end = tr.before.content.findDiffEnd(tr.doc.content);
  if (end && match.from >= Math.max(end.a, start)) {
    return { from: match.from + end.b - end.a, to: match.to + end.b - end.a };
  }

  return { from: start, to: start };
}

/** A find bar's search in one editor (createFindSession): a store for useSyncExternalStore, and what it does. */
export interface FindSession {
  subscribe(listener: () => void): () => void;
  get(): FindResult;
  /**
   * Looks for `query` from the current match on (or from the caret): it
   * becomes current, and is shown if it can be seen. With `show` false, not
   * yet: Next then goes to it, not past it (Enter before typing paused).
   */
  search(query: FindQuery, show?: boolean): void;
  /** Looks from the caret again (the bar asked for again): the selection's text, to look for, or null. */
  restart(): string | null;
  /** Goes to the next match: revealed, selected and scrolled into view. The current one first, if it was not gone to. */
  next(): void;
  /** Goes to the match before the current one. */
  previous(): void;
  /** The bar closes: the current match, if it was gone to or can be seen, selected, for the editor to take focus there. */
  finish(): void;
  /** The bar grew over the text: the current match, if it was gone to or can be seen, scrolled clear of it again. */
  show(): void;
  /**
   * Goes to the current match unless it was gone to or can be seen, and
   * still can be (not out of a wide table's view, say): whether it had to,
   * which was all a press did then.
   */
  reveal(): boolean;
  /** Takes every highlight away until the matches are found again: before a change that replaces them all. */
  clear(): void;
  /** Every match now, found again first if the document changed. */
  matches(): readonly FindMatch[];
  /** The current match now, found again first if the document changed; null without one. */
  current(): FindMatch | null;
  /** After a replace that ends at `pos`: the first match from there on (or the first of all) is gone to. */
  goFrom(pos: number): void;
}

/**
 * The search a find bar runs in `editor`: the matches drawn
 * (drawFindHighlights) while something listens, FIND_DRAWN at most around the
 * current one, and found again as the document changes: at most every
 * FIND_DELAY_MS for this person's changes, at once for a collaborator's.
 * The current match stays current while it still matches, wherever the change
 * moved it; if it went, the next one after where it was is current. Whatever
 * acts on the matches (Next, a replace) finds them again first if the
 * document changed since, also while a keyboard composes a word in the text;
 * only the drawing waits for the word's end, as a highlight drawn under it
 * would break the word.
 *
 * Only what differs is drawn anew: the current match has a highlight of its
 * own, so Next changes two highlights and not all of them, and a change
 * changes those of the blocks it made differ.
 *
 * Going to a match (next, previous) reveals it first: its closed sections
 * open (stored, as a press on their toggles is, but no step of Undo), and it
 * is selected, so the tab it is in shows and its slide scrolls into the
 * carousel's view (TabsView, showSlide). Then it scrolls into `band`, and
 * sideways into the view of a wide table or a code block it is in. A search
 * only shows the current match where it can already be seen: what it takes
 * to reveal one waits for the person to go to it.
 */
export function createFindSession(editor: Editor, band: () => FindBand): FindSession {
  const listeners = new Set<() => void>();
  let query: FindQuery = { text: '', matchCase: false, matchAccents: false };
  let key = keyOf(query);
  let matches: FindMatch[] = [];
  // The document the matches were found in: any other, and they are found again before use.
  let searched: ProseMirrorNode | null = null;
  let current = -1;
  // The current match, moved with each change; else where to look from.
  let at: FindMatch = { from: editor.state.selection.from, to: editor.state.selection.from };
  // The current match was gone to, or could be seen when it became current.
  let seen = false;
  // The first match highlighted: FIND_DRAWN of them at most, from this one on.
  let first = 0;
  let result: FindResult = { text: '', count: 0, current: -1, replaceable: 0 };
  let timer = 0;
  // A keyboard composed a word in the text while the highlights were to change: its end draws them.
  let undrawn = false;

  const publish = () => {
    const replaceable = matches.reduce((sum, match) => (match.chip ? sum : sum + 1), 0);
    if (
      result.text !== query.text ||
      result.count !== matches.length ||
      result.current !== current ||
      result.replaceable !== replaceable
    ) {
      result = { text: query.text, count: matches.length, current, replaceable };
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  const draw = () => {
    if (editor.isDestroyed) {
      return;
    }
    const { view } = editor;
    if (view.composing) {
      undrawn = true;

      return;
    }
    undrawn = false;
    // The highlights move on only once the current match nears one of their ends.
    if (matches.length <= FIND_DRAWN) {
      first = 0;
    } else if (current < first + FIND_DRAWN / 5 || current >= first + FIND_DRAWN - FIND_DRAWN / 5) {
      first = Math.max(current - FIND_DRAWN / 2, 0);
    }
    first = Math.min(first, Math.max(matches.length - FIND_DRAWN, 0));
    const wanted = current === -1 ? [] : matches.slice(first, first + FIND_DRAWN);
    // What is drawn now, moved with each change since, and what of it differs.
    const drawn = findHighlights(view.state);
    const kept = new Map<string, Decoration>();
    const gone: Decoration[] = [];
    let currentKept = false;
    for (const highlight of drawn.find()) {
      const spot = `${highlight.from}:${highlight.to}`;
      if ((highlight.spec as { current?: boolean }).current === true) {
        if (current !== -1 && !currentKept && highlight.from === at.from && highlight.to === at.to) {
          currentKept = true;
        } else {
          gone.push(highlight);
        }
      } else if (kept.has(spot)) {
        gone.push(highlight);
      } else {
        kept.set(spot, highlight);
      }
    }
    const added: Decoration[] = [];
    for (const match of wanted) {
      if (!kept.delete(`${match.from}:${match.to}`)) {
        added.push(highlightOf(match));
      }
    }
    gone.push(...kept.values());
    if (current !== -1 && !currentKept) {
      added.push(currentOf(at));
    }
    if (gone.length === 0 && added.length === 0) {
      return;
    }
    const { doc } = view.state;
    // Changed in place; or drawn anew where most of it changes, which costs no more.
    drawFindHighlights(
      view,
      gone.length + added.length < wanted.length
        ? drawn.remove(gone).add(doc, added)
        : DecorationSet.create(doc, [...wanted.map(highlightOf), ...(current === -1 ? [] : [currentOf(at)])]),
    );
  };

  // The match that is current now: the one that was, if it still matches;
  // else the first from where it was on, or the first of all.
  const pick = () => {
    const same = matches.findIndex((match) => match.from === at.from && match.to === at.to);
    if (same === -1) {
      const after = matches.findIndex((match) => match.from >= at.from);
      current = matches.length === 0 ? -1 : Math.max(after, 0);
      seen = false;
    } else {
      current = same;
    }
    if (current !== -1) {
      at = matches[current]!;
    }
  };

  // The matches in the document as it is now.
  const findNow = () => {
    matches = findMatches(editor.state.doc, query, wordsShown(editor.view));
    searched = editor.state.doc;
    pick();
  };

  const search = () => {
    window.clearTimeout(timer);
    timer = 0;
    if (editor.isDestroyed) {
      return;
    }
    findNow();
    draw();
    publish();
  };

  const flush = () => {
    if (!editor.isDestroyed && editor.state.doc !== searched) {
      search();
    }
  };

  // The current match was gone to, or could be seen, and still can be: not
  // hidden, nor out of a wide table's view, the table scrolled away from it.
  const shown = () =>
    current !== -1 && seen && !editor.isDestroyed && !hiddenAt(editor.view, at.from) && !aside(editor.view, at);

  // A new search, or one from the caret: its current match shows if it can be seen.
  const glance = () => {
    if (current === -1 || hiddenAt(editor.view, at.from)) {
      return;
    }
    seen = true;
    scrollIntoBand(editor.view, at, band());
  };

  const go = (index: number) => {
    current = index;
    at = matches[index]!;
    const { view } = editor;
    openSectionsAround(view, at.from);
    // Opening one changed the document, if not where the matches are: `at` followed it.
    if (view.state.doc !== searched) {
      findNow();
    }
    seen = true;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at.from, at.to)));
    showSlide(view);
    draw();
    publish();
    scrollIntoBand(view, at, band());
  };

  const changed = ({
    transaction,
    appendedTransactions,
  }: {
    transaction: Transaction;
    appendedTransactions: Transaction[];
  }) => {
    let any = false;
    let synced = false;
    for (const tr of [transaction, ...appendedTransactions]) {
      if (tr.docChanged) {
        at = follow(at, tr);
        any = true;
        synced ||= isSyncChange(tr);
      }
    }
    if (!any || query.text === '') {
      return;
    }
    // A collaborator's change replaces the blocks it touched whole, which
    // takes their highlights away: drawn again at once, not a moment later.
    if (synced) {
      search();
    } else if (timer === 0) {
      timer = window.setTimeout(search, FIND_DELAY_MS);
    }
  };

  // The word is done: found again and drawn, once the editor has read it in.
  const composed = () => {
    if (undrawn && timer === 0) {
      timer = window.setTimeout(search, FIND_DELAY_MS);
    }
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1 && !editor.isDestroyed) {
        editor.on('transaction', changed);
        editor.view.dom.addEventListener('compositionend', composed);
        // Back after a pause (React mounts twice in development): drawn again.
        if (query.text !== '') {
          search();
        }
      }

      return () => {
        if (!listeners.delete(listener) || listeners.size > 0) {
          return;
        }
        window.clearTimeout(timer);
        timer = 0;
        editor.off('transaction', changed);
        if (!editor.isDestroyed) {
          editor.view.dom.removeEventListener('compositionend', composed);
          drawFindHighlights(editor.view, DecorationSet.empty);
        }
      };
    },
    get: () => result,
    search: (next, show = true) => {
      if (keyOf(next) === key) {
        return;
      }
      query = next;
      key = keyOf(next);
      search();
      if (show) {
        glance();
      }
    },
    restart: () => {
      const { state } = editor;
      at = { from: state.selection.from, to: state.selection.from };
      seen = false;
      if (query.text !== '') {
        search();
        glance();
      }

      return selectedText(state);
    },
    next: () => {
      flush();
      if (matches.length > 0) {
        go(seen ? (current + 1) % matches.length : current);
      }
    },
    previous: () => {
      flush();
      if (matches.length > 0) {
        go((current - 1 + matches.length) % matches.length);
      }
    },
    finish: () => {
      flush();
      if (shown()) {
        const { view } = editor;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at.from, at.to)));
      }
    },
    show: () => {
      flush();
      if (shown()) {
        scrollIntoBand(editor.view, at, band());
      }
    },
    reveal: () => {
      flush();
      if (current === -1 || shown()) {
        return false;
      }
      go(current);

      return true;
    },
    clear: () => {
      window.clearTimeout(timer);
      timer = 0;
      if (!editor.isDestroyed) {
        drawFindHighlights(editor.view, DecorationSet.empty);
      }
    },
    matches: () => {
      flush();

      return matches;
    },
    current: () => {
      flush();

      return current === -1 ? null : at;
    },
    goFrom: (pos) => {
      flush();
      if (matches.length === 0) {
        return;
      }
      const after = matches.findIndex((match) => match.from >= pos);
      go(Math.max(after, 0));
    },
  };
}
