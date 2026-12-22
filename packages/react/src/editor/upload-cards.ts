import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { UploadCardPlace } from '../models/upload-card-place.model.js';

import { blockInsertPoint } from './insert-block.js';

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

/** What a transaction asks of the cards, besides following its changes. */
type CardsMeta =
  { add: UploadCardPlace[]; replace?: number } | { remove: number } | { land: number; block: LandedBlock };

const CARDS = new PluginKey<readonly UploadCardPlace[]>('zreUploadCards');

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
 * A card's place after `tr`, typed or a collaborator's: followed as an
 * insert's place is (insertRange), its "/query" with it while that is there.
 * Once the place itself is gone (deleted across), the card stays where it
 * was: just after what took the place of what held it, and replaces
 * nothing. Its line deleted, where that line was; written again whole, as
 * y-tiptap writes each line a collaborator typed in, after the line as it
 * is now. Never where the selection is: that may be far away, and the
 * file was meant for here.
 */
function mapCard(card: UploadCardPlace, tr: Transaction): UploadCardPlace {
  const end = tr.mapping.mapResult(card.to, card.assoc);
  if (end.deletedAcross) {
    const to = tr.mapping.map(card.to, 1);

    return { ...card, from: to, to, assoc: 1, text: '' };
  }
  if (!card.text) {
    return { ...card, from: end.pos, to: end.pos };
  }
  const start = tr.mapping.mapResult(card.from, -1);

  return !start.deletedAcross && start.pos <= end.pos
    ? { ...card, from: start.pos, to: end.pos }
    : { ...card, from: end.pos, to: end.pos, text: '' };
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
 */
function decorate(state: EditorState): DecorationSet {
  const widgets = (CARDS.getState(state) ?? []).flatMap((card) => {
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

/**
 * Shows cards: their places, in the document as it is now; in place of the
 * place held for them (`replace`), and in its order among the others, when
 * one was.
 */
export function addCards(tr: Transaction, places: UploadCardPlace[], replace?: number): Transaction {
  return tr.setMeta(CARDS, (replace === undefined ? { add: places } : { add: places, replace }) satisfies CardsMeta);
}

/** Takes a card away: called off, removed, or its block put in elsewhere. */
export function removeCard(tr: Transaction, id: number): Transaction {
  return tr.setMeta(CARDS, { remove: id } satisfies CardsMeta);
}

/** Takes the card away in the transaction that put its block in, where `block` says. */
export function landCard(tr: Transaction, id: number, block: LandedBlock): Transaction {
  return tr.setMeta(CARDS, { land: id, block } satisfies CardsMeta);
}

/** A card's place now; null once it is gone. */
export function cardPlace(state: EditorState, id: number): UploadCardPlace | null {
  return CARDS.getState(state)?.find((card) => card.id === id) ?? null;
}

/**
 * Upload cards: where a file's block will go in, a card while the file
 * uploads (UploadCard, drawn by what sends files), until the block takes
 * its place. From the moment files are pasted, dropped or picked, a place
 * is held for them where they go, with no card yet: followed as a card's
 * is while what sends them loads, then taken by their cards (`addCards`
 * with `replace`).
 *
 * Decorations, never nodes: nothing half uploaded is stored, sent to a
 * collaborator or put in the undo history, and no local URL ever enters
 * the document. A card shows while transactions with no steps come and go
 * (adding, removing), so the history sees nothing until the block goes in,
 * in one transaction, one undo step.
 *
 * Each card's place follows every transaction, typed or a collaborator's
 * (y-tiptap's, appended ones too), as an insert's place does: the plugin's
 * state is worked out again for each. One whose place is deleted stays
 * where it was (`mapCard`). Where several show at one spot, they keep the
 * order they were added in, and the block of one that finishes first goes
 * in between the ones before it and the ones after it (`landCard`).
 */
export const UploadCards = Extension.create({
  name: 'zreUploadCards',

  addProseMirrorPlugins() {
    return [
      new Plugin<readonly UploadCardPlace[]>({
        key: CARDS,
        state: {
          init: () => [],
          apply: (tr, cards, oldState) => {
            const meta = tr.getMeta(CARDS) as CardsMeta | undefined;
            if (meta && 'land' in meta) {
              return landed(cards, meta.land, meta.block, tr, oldState.doc);
            }
            let next = tr.docChanged ? cards.map((card) => mapCard(card, tr)) : cards;
            if (meta && 'add' in meta) {
              const { add, replace } = meta;
              next = next.some((card) => card.id === replace)
                ? next.flatMap((card) => (card.id === replace ? add : [card]))
                : [...next, ...add];
            } else if (meta && 'remove' in meta) {
              next = next.filter((card) => card.id !== meta.remove);
            }

            return next;
          },
        },
        props: { decorations: decorate },
      }),
    ];
  },
});
