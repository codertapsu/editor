import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';

import type { UploadCardPlace } from '../models/upload-card-place.model.js';

/**
 * The cards: their places, and what draws them (drawCards, in what sends
 * files), given with the first cards that have something to draw: null
 * until then, as only places held for files show nothing.
 */
interface Cards {
  places: readonly UploadCardPlace[];
  draw: ((state: EditorState, places: readonly UploadCardPlace[]) => DecorationSet) | null;
}

/** Where the cards are once a block went in, worked out by what sends files (landCard), from the transaction that put it in. */
type Land = (places: readonly UploadCardPlace[], tr: Transaction, before: ProseMirrorNode) => UploadCardPlace[];

/** What a transaction asks of the cards, besides following its changes. */
type CardsMeta =
  { add: UploadCardPlace[]; replace?: number; draw?: Cards['draw'] } | { remove: number } | { land: Land };

const CARDS = new PluginKey<Cards>('zreUploadCards');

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
export function mapCard(card: UploadCardPlace, tr: Transaction): UploadCardPlace {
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
 * Shows cards: their places, in the document as it is now; in place of the
 * place held for them (`replace`), and in its order among the others, when
 * one was. With what draws them (`draw`), from what sends files: a place
 * held for files, with nothing to draw, comes without.
 */
export function addCards(
  tr: Transaction,
  places: UploadCardPlace[],
  replace?: number,
  draw?: Cards['draw'],
): Transaction {
  return tr.setMeta(CARDS, { add: places, replace, draw } satisfies CardsMeta);
}

/** Takes a card away: called off, removed, or its block put in elsewhere. */
export function removeCard(tr: Transaction, id: number): Transaction {
  return tr.setMeta(CARDS, { remove: id } satisfies CardsMeta);
}

/** The cards where `land` puts them, in the transaction that put a block in (landCard). */
export function landCards(tr: Transaction, land: Land): Transaction {
  return tr.setMeta(CARDS, { land } satisfies CardsMeta);
}

/** A card's place now; null once it is gone. */
export function cardPlace(state: EditorState, id: number): UploadCardPlace | null {
  return CARDS.getState(state)?.places.find((card) => card.id === id) ?? null;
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
 *
 * Only the places are here, in the editor's first load, with the plugin,
 * which ProseMirror takes only as the editor is made: a plugin added later
 * makes it take down and set up again every plugin's view, the one that
 * binds a shared document included. A place is held at once, in the
 * paste's or the drop's own event, and followed from then on, while what
 * sends files loads; what draws the cards, and where the others go once a
 * block went in, come with it (drawCards, landCard).
 */
export const UploadCards = Extension.create({
  name: 'zreUploadCards',

  addProseMirrorPlugins() {
    return [
      new Plugin<Cards>({
        key: CARDS,
        state: {
          init: () => ({ places: [], draw: null }),
          apply: (tr, cards, oldState) => {
            const meta = tr.getMeta(CARDS) as CardsMeta | undefined;
            if (!meta && !tr.docChanged) {
              return cards;
            }
            const { places, draw } = cards;
            if (meta && 'land' in meta) {
              return { places: meta.land(places, tr, oldState.doc), draw };
            }
            let next = tr.docChanged ? places.map((card) => mapCard(card, tr)) : places;
            if (meta && 'add' in meta) {
              const { add, replace } = meta;
              next = next.some((card) => card.id === replace)
                ? next.flatMap((card) => (card.id === replace ? add : [card]))
                : [...next, ...add];

              return { places: next, draw: meta.draw ?? draw };
            }
            if (meta && 'remove' in meta) {
              next = next.filter((card) => card.id !== meta.remove);
            }

            return { places: next, draw };
          },
        },
        props: {
          decorations: (state) => {
            const cards = CARDS.getState(state);

            return cards?.draw?.(state, cards.places) ?? null;
          },
        },
      }),
    ];
  },
});
