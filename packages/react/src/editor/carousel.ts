import { CAROUSEL_ASPECTS, type CarouselAspect, carouselAspect } from '@codertapsu/editor-core';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import {
  type Command,
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import { caretAfter } from './leave-block.js';
import { findAgain, type TrackedChanges } from './track-changes.js';
import { isSyncChange } from './y-keys.js';

/**
 * The slide the selection is on, its carousel, and its place among the
 * slides: a picture selected in a carousel, or a caret in a line of text
 * that is one of its slides.
 */
export function slideAt(state: EditorState): {
  carousel: { node: ProseMirrorNode; pos: number };
  slide: { node: ProseMirrorNode; pos: number };
  index: number;
} | null {
  const { selection } = state;
  if (selection instanceof NodeSelection) {
    const $pos = selection.$from;
    return $pos.parent.type.name === 'carousel'
      ? {
          carousel: { node: $pos.parent, pos: $pos.before() },
          slide: { node: selection.node, pos: selection.from },
          index: $pos.index(),
        }
      : null;
  }
  const { $from } = selection;
  if ($from.depth < 2 || $from.node(-1).type.name !== 'carousel') {
    return null;
  }

  return {
    carousel: { node: $from.node(-1), pos: $from.before(-1) },
    slide: { node: $from.parent, pos: $from.before() },
    index: $from.index(-1),
  };
}

/**
 * The slide at `index` of the carousel at `carouselPos` in `doc`, and where
 * it starts; null when there is no such carousel or slide.
 */
export function slideIn(
  doc: ProseMirrorNode,
  carouselPos: number,
  index: number,
): { node: ProseMirrorNode; pos: number } | null {
  const carousel = doc.nodeAt(carouselPos);
  const node = carousel?.type.name === 'carousel' ? carousel.maybeChild(index) : null;

  return carousel && node ? { node, pos: slidePos(carousel, carouselPos, index) } : null;
}

/** The slide at `index` of the carousel at `carouselPos` selected: a picture whole, a caret at a line's start (or end). */
export function selectSlide(tr: Transaction, carouselPos: number, index: number, atEnd = false): Transaction {
  const carousel = tr.doc.nodeAt(carouselPos);
  const pos = carousel ? slidePos(carousel, carouselPos, index) : carouselPos + 1;
  const slide = tr.doc.nodeAt(pos);

  return tr.setSelection(
    slide?.isAtom
      ? NodeSelection.create(tr.doc, pos)
      : TextSelection.create(tr.doc, pos + 1 + (atEnd && slide ? slide.content.size : 0)),
  );
}

/** Where the slide at `index` of `carousel` (at `carouselPos`) starts. */
function slidePos(carousel: ProseMirrorNode, carouselPos: number, index: number): number {
  let pos = carouselPos + 1;
  for (let i = 0; i < index && i < carousel.childCount; i += 1) {
    pos += carousel.child(i).nodeSize;
  }

  return pos;
}

/**
 * Where a picture asked for after a slide goes once it is uploaded: just
 * after that slide (`anchor`, at `index` of the carousel at `carouselPos`
 * when the picker opened), followed through every change since. y-tiptap
 * writes a collaborator's edit anywhere in a carousel by replacing all of
 * it, so a place inside maps as deleted though the carousel is still
 * there: it is then found again as the one carousel holding the anchor,
 * else as the only carousel (findAgain). After the anchor where it still
 * is, else at its old place, at most the end. Null when the carousel is
 * gone or cannot be told apart.
 */
function slidePlace(
  doc: ProseMirrorNode,
  changes: TrackedChanges,
  target: { carouselPos: number; index: number; anchor: ProseMirrorNode },
): number | null {
  const { carouselPos, index, anchor } = target;
  const holdsAnchor = (node: ProseMirrorNode) => {
    let holds = false;
    node.forEach((child) => {
      holds ||= child.eq(anchor);
    });

    return holds;
  };
  const at =
    findAgain(doc, changes, carouselPos, (node) => node.type.name === 'carousel' && holdsAnchor(node)) ??
    findAgain(doc, changes, carouselPos, (node) => node.type.name === 'carousel');
  const carousel = at === null ? null : doc.nodeAt(at);
  if (at === null || !carousel) {
    return null;
  }
  let after = carousel.maybeChild(index)?.eq(anchor) ? index : -1;
  carousel.forEach((child, _offset, i) => {
    if (after < 0 && child.eq(anchor)) {
      after = i;
    }
  });

  return slidePos(carousel, at, Math.min(after < 0 ? index + 1 : after + 1, carousel.childCount));
}

/**
 * The picture uploaded for a carousel, as a slide where it was asked for
 * (slidePlace), selected; else on its own where the carousel was, as a
 * block: the carousel went meanwhile. One transaction. Whether it went
 * into a carousel.
 */
export function insertImageSlide(
  tr: Transaction,
  target: { carouselPos: number; index: number; anchor: ProseMirrorNode },
  changes: TrackedChanges,
  image: ProseMirrorNode,
): boolean {
  const place = slidePlace(tr.doc, changes, target);
  if (place !== null) {
    tr.insert(place, image);
    tr.setSelection(NodeSelection.create(tr.doc, place)).scrollIntoView();

    return true;
  }
  const $at = tr.doc.resolve(Math.min(changes.moves.map(target.carouselPos, -1), tr.doc.content.size));
  tr.insert($at.parent.inlineContent ? $at.after() : $at.pos, image).scrollIntoView();

  return false;
}

/** A new slide of text after this one, the caret in it: one undo step. */
export const addTextSlide: Command = (state, dispatch) => {
  const at = slideAt(state);
  const paragraph = state.schema.nodes['paragraph'];
  if (!at || !paragraph) {
    return false;
  }
  if (dispatch) {
    const pos = at.slide.pos + at.slide.node.nodeSize;
    const tr = state.tr.insert(pos, paragraph.create());
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
  }

  return true;
};

/**
 * Moves the slide before (-1) or after (1) its neighbour: one undo step. As
 * steps, tabs and blocks move, the neighbour goes around the slide, so the
 * slide's own positions only shift: the selection (a picture's too), undo
 * and a collaborator's caret keep their place. False at either end: the
 * button's "can it move" check.
 */
export const moveSlide =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    const at = slideAt(state);
    const neighbour = at ? at.carousel.node.maybeChild(at.index + direction) : null;
    if (!at || !neighbour) {
      return false;
    }
    if (dispatch) {
      const start = at.slide.pos;
      const end = start + at.slide.node.nodeSize;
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

/** Deletes the carousel the selection is in, every slide with it, a line in its place, the caret in it: one undo step. */
export const deleteCarousel: Command = (state, dispatch) => {
  const at = slideAt(state);
  const paragraph = state.schema.nodes['paragraph'];
  if (!at || !paragraph) {
    return false;
  }
  if (dispatch) {
    const { carousel } = at;
    const tr = state.tr.replaceWith(carousel.pos, carousel.pos + carousel.node.nodeSize, paragraph.create());
    dispatch(tr.setSelection(TextSelection.create(tr.doc, carousel.pos + 1)).scrollIntoView());
  }

  return true;
};

/**
 * Deletes the slide, selecting the one now in its place (the next, else the
 * one before). The last slide takes the carousel with it, a line in its
 * place (deleteCarousel): an empty slide would show as nothing. One undo step.
 */
export const deleteSlide: Command = (state, dispatch) => {
  const at = slideAt(state);
  if (!at) {
    return false;
  }
  const { carousel, slide, index } = at;
  if (carousel.node.childCount === 1) {
    return deleteCarousel(state, dispatch);
  }
  if (dispatch) {
    const tr = state.tr.delete(slide.pos, slide.pos + slide.node.nodeSize);
    dispatch(selectSlide(tr, carousel.pos, Math.min(index, carousel.node.childCount - 2)).scrollIntoView());
  }

  return true;
};

/** Sets the carousel's shape (1:1, 4:3, 16:9, or its pictures' own): one undo step, the selection kept. */
export function setCarouselAspect(aspect: CarouselAspect): Command {
  return (state, dispatch) => {
    const at = slideAt(state);
    if (!at) {
      return false;
    }
    if (dispatch) {
      const { selection } = state;
      const tr = state.tr.setNodeMarkup(at.carousel.pos, undefined, { ...at.carousel.node.attrs, aspect });
      dispatch(tr.setSelection(selection.map(tr.doc, tr.mapping)));
    }

    return true;
  };
}

/** The shapes the dock offers, in order: the carousel's own (CAROUSEL_ASPECTS). */
export const CAROUSEL_SHAPES: readonly CarouselAspect[] = CAROUSEL_ASPECTS;

/**
 * Enter on an empty last slide of text leaves the carousel for a line just
 * after it: that slide goes (the carousel with it, if it was its only
 * slide). Enter in any other slide of text is the editor's own: the line
 * splits, its rest the next slide.
 */
export const carouselEnter: Command = (state, dispatch) => {
  const at = slideAt(state);
  if (
    !at ||
    !(state.selection instanceof TextSelection) ||
    !state.selection.empty ||
    at.slide.node.content.size > 0 ||
    at.index !== at.carousel.node.childCount - 1
  ) {
    return false;
  }
  const { carousel, slide } = at;
  if (carousel.node.childCount === 1) {
    return deleteCarousel(state, dispatch);
  }
  const tr = caretAfter(state.tr.delete(slide.pos, slide.pos + slide.node.nodeSize), carousel.pos);
  if (tr) {
    dispatch?.(tr);
  }

  return Boolean(tr);
};

/**
 * Backspace (-1) and Delete (1) at a carousel, which a key never leaves
 * with no slide, nor selects whole (unseen, the next letter typed would
 * replace it all):
 * - On its only slide, selected (a picture) or an empty line of text, the
 *   carousel goes, a line in its place, as with the row's "Delete slide".
 *   ProseMirror's own would fill it with an empty picture. Backspace on an
 *   empty first line, which joins nothing, deletes that slide likewise.
 * - At the start of the line just after it (Backspace), or the end of the
 *   line just before it (Delete), the caret goes into its slide on that
 *   side, as into a table's cell elsewhere: a picture selected, a line of
 *   text at its end or start. An empty line there goes first, as
 *   ProseMirror's own does. Not from code, whose own keys clear it first.
 * Any other press is the editor's own.
 */
export const carouselDelete =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    const { selection } = state;
    const at = slideAt(state);
    if (at) {
      const emptyLine = selection instanceof TextSelection && selection.empty && at.slide.node.content.size === 0;
      const only = at.carousel.node.childCount === 1;
      // An empty first line joins nothing on Backspace: it goes, the next slide in its place.
      return (only && (selection instanceof NodeSelection || emptyLine)) ||
        (emptyLine && direction < 0 && at.index === 0)
        ? deleteSlide(state, dispatch)
        : false;
    }
    const { $from } = selection;
    const line = $from.parent;
    if (
      !(selection instanceof TextSelection) ||
      !selection.empty ||
      !line.isTextblock ||
      line.type.spec.code ||
      $from.depth < 1 ||
      $from.parentOffset !== (direction < 0 ? 0 : line.content.size)
    ) {
      return false;
    }
    const linePos = $from.before();
    const $line = state.doc.resolve(linePos);
    const carousel = direction < 0 ? $line.nodeBefore : state.doc.resolve($from.after()).nodeAfter;
    if (carousel?.type.name !== 'carousel') {
      return false;
    }
    if (dispatch) {
      const tr = state.tr;
      let carouselPos = direction < 0 ? linePos - carousel.nodeSize : $from.after();
      if (line.content.size === 0 && $line.parent.canReplace($line.index(), $line.index() + 1)) {
        tr.delete(linePos, linePos + line.nodeSize);
        carouselPos = tr.mapping.map(carouselPos);
      }
      const index = direction < 0 ? carousel.childCount - 1 : 0;
      dispatch(selectSlide(tr, carouselPos, index, direction < 0).scrollIntoView());
    }

    return true;
  };

/**
 * The carousels left holding nothing but the empty picture ProseMirror
 * fills an emptied one with, and where they start, last first.
 */
function emptiedCarousels(doc: ProseMirrorNode): number[] {
  const found: number[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'carousel') {
      return !node.isTextblock;
    }
    const only = node.childCount === 1 ? node.child(0) : null;
    if (only?.type.name === 'image' && !only.attrs['src']) {
      found.unshift(pos);
    }

    return false;
  });

  return found;
}

/**
 * Enter, Backspace and Delete in carousels (carouselEnter, carouselDelete).
 * Its place in the editor's extensions puts it after the suggestion lists,
 * which keep their Enter, and before Tiptap's own.
 *
 * A cut or a drag of a carousel's last slide goes through no key, and
 * ProseMirror fills the emptied carousel with an empty picture: after this
 * editor's own changes, such a carousel goes, a line in its place, as with
 * "Delete slide" (after a cut, the caret in it; a drag keeps its drop).
 * Never after a collaborator's (y-tiptap's sync): their editor repairs its
 * own, and a repair on sync could fight theirs.
 */
export const CarouselKeys = Extension.create({
  name: 'zreCarouselKeys',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreCarouselEmptied'),
        appendTransaction: (transactions, _previous, state) => {
          const paragraph = state.schema.nodes['paragraph'];
          if (!paragraph || !transactions.some((tr) => tr.docChanged && !isSyncChange(tr))) {
            return null;
          }
          const emptied = emptiedCarousels(state.doc);
          if (!emptied.length) {
            return null;
          }
          const cut = transactions.some((tr) => tr.getMeta('uiEvent') === 'cut');
          const tr = state.tr;
          for (const pos of emptied) {
            const carousel = tr.doc.nodeAt(pos);
            if (!carousel) {
              continue;
            }
            const inside = state.selection.from >= pos && state.selection.to <= pos + carousel.nodeSize;
            tr.replaceWith(pos, pos + carousel.nodeSize, paragraph.create());
            if (inside || cut) {
              tr.setSelection(TextSelection.create(tr.doc, pos + 1));
            }
          }

          return tr;
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    const run = (command: Command) => () =>
      this.editor.commands.command(({ state, dispatch }) => command(state, dispatch));

    return {
      Enter: run(carouselEnter),
      Backspace: run(carouselDelete(-1)),
      'Mod-Backspace': run(carouselDelete(-1)),
      'Shift-Backspace': run(carouselDelete(-1)),
      Delete: run(carouselDelete(1)),
      'Mod-Delete': run(carouselDelete(1)),
    };
  },
});

/**
 * How far the strip that holds the slide starting at `pos` must scroll for
 * it to show whole, to its own snap point (its start at the strip's, inside
 * its scroll padding): 0 when it shows whole, or is not drawn.
 */
function slideOffset(view: EditorView, pos: number): { strip: HTMLElement; offset: number } | null {
  const slide = view.nodeDOM(pos);
  // The strip holds the slides: the carousel's own element, or the one its
  // view draws them in (SliderView), its bar beside it.
  const strip = slide instanceof HTMLElement ? slide.parentElement : null;
  if (!(strip instanceof HTMLElement) || !(slide instanceof HTMLElement)) {
    return null;
  }
  const style = getComputedStyle(strip);
  const box = strip.getBoundingClientRect();
  const start = box.left + strip.clientLeft + (parseFloat(style.scrollPaddingLeft) || 0);
  const end = box.left + strip.clientLeft + strip.clientWidth - (parseFloat(style.scrollPaddingRight) || 0);
  const shown = slide.getBoundingClientRect();

  return { strip, offset: shown.left < start - 1 || shown.right > end + 1 ? shown.left - start : 0 };
}

/**
 * Scrolls the strip of the carousel the selection is in so the slide it is
 * on shows whole, if it does not, the strip alone. Nothing to measure or
 * move outside carousels. The find bar's too, for a match on a slide the
 * strip was swiped away from.
 */
export function showSlide(view: EditorView): void {
  const at = slideAt(view.state);
  const moved = at ? slideOffset(view, at.slide.pos) : null;
  if (moved && moved.offset !== 0) {
    moved.strip.scrollLeft += moved.offset;
  }
}

/**
 * Whether `pos` is on a slide its carousel's strip does not show whole, as
 * when the strip was swiped away from it: showSlide would scroll to it.
 * False outside carousels.
 */
export function offSlide(view: EditorView, pos: number): boolean {
  const $pos = view.state.doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth - 1).type.name === 'carousel') {
      return (slideOffset(view, $pos.before(depth))?.offset ?? 0) !== 0;
    }
  }

  return false;
}

/**
 * Keeps the slide the selection is on in its strip's view. ProseMirror
 * scrolls the caret into view, but a strip snaps to its slides, so a short
 * scroll (onto a line of text in the next slide) snaps back to the slide
 * it was on, the caret out of sight. Once the selection is on another
 * slide (moved to one, or the slide moved), that slide is shown whole
 * (showSlide). Typing in a slide, or a swipe of the strip, moves nothing.
 */
export const CarouselView = Extension.create({
  name: 'zreCarouselView',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreCarouselView'),
        view: () => ({
          update: (view, previous) => {
            if (view.state.selection.eq(previous.selection)) {
              return;
            }
            const now = slideAt(view.state);
            const before = slideAt(previous);
            if (now && (now.carousel.pos !== before?.carousel.pos || now.index !== before.index)) {
              showSlide(view);
            }
          },
        }),
      }),
    ];
  },
});

/** The slide the selection is on, as the dock shows it (a picture, or a line of text); null outside carousels. */
export function carouselState(
  state: EditorState,
): { aspect: CarouselAspect; picture: boolean; canMoveLeft: boolean; canMoveRight: boolean } | null {
  const at = slideAt(state);

  return at
    ? {
        aspect: carouselAspect(at.carousel.node.attrs['aspect']),
        picture: at.slide.node.type.name === 'image',
        canMoveLeft: moveSlide(-1)(state),
        canMoveRight: moveSlide(1)(state),
      }
    : null;
}
