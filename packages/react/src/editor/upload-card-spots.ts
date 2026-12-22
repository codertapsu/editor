import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { UploadCardPlace } from '../models/upload-card-place.model.js';

import { blockInsertPoint } from './insert-block.js';
import { landCards, mapCard } from './upload-cards.js';

// Where upload cards show, and where the others go once a block went in for
// one: what sends files draws and lands its cards with, loaded with it, while
// the editor's first load only keeps their places (UploadCards).

/**
 * Where a block that went in for a card lies, in the document after the
 * transaction that put it in: the block, and the slide in it when it started
 * an image slider.
 */
export interface LandedBlock {
  from: number;
  to: number;
  slide?: { from: number; to: number };
}

// The events a card leaves to the editor: a file dragged over one, or dropped
// on it, is the editor's to take. Every other (a press on its buttons, a key
// on them) is the card's own.
const DRAG_AND_DROP = /^(dragenter|dragover|dragleave|drop)$/;

/**
 * Where a card shows: where its block would go in now (blockInsertPoint),
 * and never inside a line. After the line its place is in, where the block
 * goes; for an empty line, which the block takes the place of, after it too,
 * so typing there moves nothing.
 */
function cardSpot(doc: ProseMirrorNode, card: UploadCardPlace): number {
  const to = Math.min(card.to, doc.content.size);
  const type = doc.type.schema.nodes[card.type];
  const point = type ? blockInsertPoint(doc, to, type) : to;
  const $point = doc.resolve(point);

  return $point.parent.inlineContent ? $point.after() : point;
}

/**
 * The cards once one has gone in. Those that showed where it did (the same
 * spot, before the change) keep their order around its block: the ones
 * before it go in just before it, the ones after it just after, however the
 * uploads finish, each staying with that block when something else is put
 * in beside it (the line the editor keeps after a last block). Pictures
 * picked with one that started an image slider join it, as its slides, in
 * their order. The others follow the change.
 */
function landed(
  cards: readonly UploadCardPlace[],
  id: number,
  block: LandedBlock,
  tr: Transaction,
  before: ProseMirrorNode,
): UploadCardPlace[] {
  const index = cards.findIndex((card) => card.id === id);
  const done = cards[index];
  if (!done) {
    return cards.map((card) => mapCard(card, tr));
  }
  const spot = cardSpot(before, done);

  return cards.flatMap((card, at) => {
    if (card === done) {
      return [];
    }
    if (cardSpot(before, card) !== spot) {
      return [mapCard(card, tr)];
    }
    const joins = block.slide && card.group === done.group && card.type === 'carousel';
    const around = joins && block.slide ? block.slide : block;
    const ahead = at < index;
    const pos = ahead ? around.from : around.to;

    return [{ ...card, type: joins ? 'image' : card.type, from: pos, to: pos, assoc: ahead ? 1 : -1, text: '' }];
  });
}

/**
 * The cards, each a widget at its spot, in their order where several share
 * one. A place held for files whose cards are not drawn yet shows nothing.
 * What UploadCards draws them with, given with the first cards to draw
 * (addCards).
 */
export function drawCards(state: EditorState, places: readonly UploadCardPlace[]): DecorationSet {
  const widgets = places.flatMap((card) => {
    const { dom } = card;

    return dom
      ? [
          // Drawn by a function, so a card that only moves keeps its element
          // in place, and the focus on its button.
          Decoration.widget(cardSpot(state.doc, card), () => dom, {
            key: `zre-upload:${card.id}`,
            side: -1,
            ignoreSelection: true,
            stopEvent: (event: Event) => !DRAG_AND_DROP.test(event.type),
          }),
        ]
      : [];
  });

  return widgets.length === 0 ? DecorationSet.empty : DecorationSet.create(state.doc, widgets);
}

/** Takes the card away in the transaction that put its block in, where `block` says, the others placed around it (`landed`). */
export function landCard(tr: Transaction, id: number, block: LandedBlock): Transaction {
  return landCards(tr, (places, mapped, before) => landed(places, id, block, mapped, before));
}
