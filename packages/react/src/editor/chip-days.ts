import { isIsoDate, isOverdue } from '@codertapsu/editor-core';
import type { Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** The moment date chips are read against, the day it falls on, and what that makes of each chip. */
interface ChipDays {
  now: Date;
  today: string;
  decorations: DecorationSet;
}

const chipDaysKey = new PluginKey<ChipDays>('zreChipDays');

/** What a date chip's decoration says: the day it was read on, and whether it is overdue. */
export interface ChipDay {
  zreChipDay: string;
  zreChipOverdue: boolean;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The calendar day `now` falls on, where the reader is, as `YYYY-MM-DD`. */
export const dayOf = (now: Date) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const isDateChip = (node: ProseMirrorNode) =>
  node.type.name === 'mention' && node.attrs['kind'] === 'date' && isIsoDate(node.attrs['id']);

/**
 * Each date chip's day, in one walk over the blocks: a chip is overdue only
 * on an unticked to-do's own line, the item's first text block, as
 * editor-core's docTodos reads a to-do; what is nested under the item, or
 * follows that line, is not the to-do's. A text block's chips are read
 * where it is, with no position looked up per chip.
 */
function read(doc: ProseMirrorNode, now: Date): ChipDays {
  const today = dayOf(now);
  const decorations: Decoration[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (!node.isTextblock) {
      return true;
    }
    const openTodo = parent?.type.name === 'taskItem' && index === 0 && parent.attrs['checked'] !== true;
    node.forEach((child, offset) => {
      if (isDateChip(child)) {
        const at = pos + 1 + offset;
        const day: ChipDay = { zreChipDay: today, zreChipOverdue: openTodo && isOverdue(child.attrs['id'], now) };
        decorations.push(Decoration.node(at, at + child.nodeSize, {}, day));
      }
    });

    return false;
  });

  return { now, today, decorations: DecorationSet.create(doc, decorations) };
}

/**
 * Whether `tr` may have changed what a date chip reads: any change to a
 * document with one, else one that puts one in (a step whose content holds
 * one, or one whose content is not there to look at, which is read anyway).
 * Typing in a note with no date chip reads nothing.
 */
function mayChangeDays(tr: Transaction, previous: ChipDays): boolean {
  if (previous.decorations !== DecorationSet.empty) {
    return true;
  }

  return tr.steps.some((step) => {
    const { slice } = step as { slice?: Slice };
    let found = slice === undefined;
    slice?.content.descendants((node) => {
      found ||= isDateChip(node);

      return !found;
    });

    return found;
  });
}

/** The moment the editor reads its date chips against: now, as of the last time it looked. */
export function chipNow(state: EditorState): Date | undefined {
  return chipDaysKey.getState(state)?.now;
}

/** What the decorations a chip view is given say of its day; null for a chip that is no date. */
export function chipDayIn(decorations: readonly Decoration[]): ChipDay | null {
  for (const decoration of decorations) {
    const spec = decoration.spec as Partial<ChipDay>;
    if (typeof spec.zreChipDay === 'string') {
      return { zreChipDay: spec.zreChipDay, zreChipOverdue: spec.zreChipOverdue === true };
    }
  }

  return null;
}

/**
 * Today, for date chips: each one's label ("Ngày mai") and whether it is
 * overdue, which it is only on an unticked to-do's own line, on a day before
 * today. Both go to the chip's view as a decoration that draws nothing, so
 * ticking the to-do, or a new day, draws the chip again (ChipView reads it).
 *
 * Today is looked at again when the editor gains focus and when the page is
 * shown again: a note left open overnight catches up as soon as someone
 * comes back to it, and nothing runs on a timer meanwhile. A new day is put
 * in with a transaction that changes nothing (no undo step, nothing for
 * collaborators), never in the middle of a composition: the next focus
 * catches up then.
 */
export function chipDaysPlugin(clock: () => Date): Plugin<ChipDays> {
  return new Plugin<ChipDays>({
    key: chipDaysKey,
    state: {
      init: (_config, state) => read(state.doc, clock()),
      apply: (tr, previous, _old, state) => {
        const moved = tr.getMeta(chipDaysKey) as Date | undefined;
        if (moved && dayOf(moved) !== previous.today) {
          return read(state.doc, moved);
        }

        return tr.docChanged && mayChangeDays(tr, previous) ? read(state.doc, previous.now) : previous;
      },
    },
    props: {
      decorations: (state) => chipDaysKey.getState(state)?.decorations,
    },
    view: (view) => {
      const lookAgain = () => {
        if (document.visibilityState === 'hidden' || view.isDestroyed || view.composing) {
          return;
        }
        const now = clock();
        if (dayOf(now) !== chipDaysKey.getState(view.state)?.today) {
          view.dispatch(view.state.tr.setMeta(chipDaysKey, now).setMeta('addToHistory', false));
        }
      };
      view.dom.addEventListener('focus', lookAgain);
      document.addEventListener('visibilitychange', lookAgain);

      return {
        destroy: () => {
          view.dom.removeEventListener('focus', lookAgain);
          document.removeEventListener('visibilitychange', lookAgain);
        },
      };
    },
  });
}
