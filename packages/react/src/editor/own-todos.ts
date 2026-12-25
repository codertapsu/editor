import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';

import type { EditorNotice } from '../models/editor-notice.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { afterComposition } from './after-composition.js';
import { answeredAt, doubtReference, rememberReference } from './reference-states.js';

/**
 * This chunk's own Vietnamese, which the code that loads it (chip-view.ts)
 * adds to the editor's words as it comes (addEditorWords says why).
 */
export { OWN_TODOS_VI } from '../i18n/own-todos-vi.js';

/** How long a tick waits before the host hears of it: time to take a slip back. */
export const TICK_WAIT = 3_000;
/** How long after somebody else ticked it a task is asked about again: their own wait, and time for the change to go in. */
export const OTHERS_WAIT = TICK_WAIT + 3_000;

/** A task's chip whose task was made of a to-do in this document (ReferenceState.own), as its view lends it. */
export interface OwnChip {
  readonly id: string;
  readonly provider: ReferenceProvider;
  readonly state: ReferenceState;
  /** Where it stands; undefined once its view is gone. */
  readonly pos: number | undefined;
  /** Asks what the task is now, where that is not known, and draws it. */
  refresh(): void;
}

/** A tick by this person's hand, in the change just made: the item it was on, or null for an undo or a redo of whatever it held. */
export interface TickByHand {
  at: number | null;
}

export interface OwnTodosOptions {
  editor: Editor;
  /** The task chips on the page now, those of OwnChip. */
  chips: () => readonly OwnChip[];
  translate: () => EditorTranslate;
  notify: (notice: EditorNotice | null) => void;
  /** Opens a task's own page, where the host does (EditorHost.openReference). */
  open: ((id: string) => void) | undefined;
  /** The tasks whose to-do was ticked here before they had said that they are its own: each to be told of it still. */
  early: ReadonlySet<string>;
}

/** A to-do and the one task of its own it holds. */
interface Tie {
  chip: OwnChip;
  pos: number;
  node: ProseMirrorNode;
}

/** What is known of a tied to-do's tick. */
interface Tick {
  readonly provider: ReferenceProvider;
  /** As the document has it, and when that last changed here: newer than the task's answer, it is what the box shows. */
  stored: boolean;
  changedAt: number;
  /** What the host is to hear, once the wait is over; null for nothing. */
  wants: boolean | null;
  wait: ReturnType<typeof setTimeout> | undefined;
  sending: boolean;
  /** Asks about the task again, after somebody else's tick. */
  asks: ReturnType<typeof setTimeout> | undefined;
}

/**
 * The to-dos of an editor whose line holds a task made of them, kept in step
 * with it. The box shows the newer of two things: the task's status, as the
 * provider said it last, and the tick in the document, as it last changed
 * here; and the tick for as long as it waits to be passed on, since an answer
 * may be of a question from before it. The status is drawn only, never written into the document, as all
 * that resolve says: every reader would write it.
 *
 * A tick by this person's hand (a press, or an undo of one) waits TICK_WAIT,
 * for whatever they press next, and is then the host's to pass on (setDone),
 * unless the task is so already. Where the host cannot, the tick goes back,
 * and the notice says why. Somebody else's tick is theirs to pass on: the
 * task is asked about again once it should have been.
 *
 * A to-do with two such tasks is tied to neither, as a tick could not say
 * which; and of two to-dos with one task, a line copied say, the first is.
 */
class OwnTodos {
  private readonly ticks = new Map<string, Tick>();
  private hand: TickByHand | null = null;

  public constructor(private readonly options: OwnTodosOptions) {
    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.passOnNow);
  }

  private get view(): EditorView {
    return this.options.editor.view;
  }

  /** The editor was drawn (after `last`, where that was a tick by this person's hand), or a task's answer came. */
  public draw(last: TickByHand | null): void {
    const hand = last === this.hand ? null : last;
    this.hand = last;
    this.look(hand);
  }

  private look(hand: TickByHand | null): void {
    for (const tie of this.ties()) {
      const stored = tie.node.attrs['checked'] === true;
      const { id } = tie.chip;
      let tick = this.ticks.get(id);
      let early = false;
      if (!tick) {
        tick = {
          provider: tie.chip.provider,
          stored,
          changedAt: -Infinity,
          wants: null,
          wait: undefined,
          sending: false,
          asks: undefined,
        };
        this.ticks.set(id, tick);
        early = this.options.early.has(id);
      }
      const changed = tick.stored !== stored;
      const pressed = early || (hand !== null && (hand.at === null ? changed : hand.at === tie.pos));
      if (changed || pressed) {
        tick.stored = stored;
        tick.changedAt = Date.now();
        clearTimeout(tick.wait);
        tick.wait = undefined;
        if (pressed) {
          this.wait(id, tick, stored);
        } else {
          this.settle(id, tick);
          this.askLater(id, tick);
        }
      }
      this.paint(tie, tick);
    }
  }

  public destroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.passOnNow);
    this.passOnNow();
    this.ticks.forEach((tick) => clearTimeout(tick.asks));
  }

  private ties(): Tie[] {
    const { doc } = this.view.state;
    const ties = new Map<number, Tie | null>();
    for (const chip of this.options.chips()) {
      const $chip = chip.pos === undefined ? null : doc.resolve(chip.pos);
      // On the to-do's own line: the first block of the item, not one nested under it.
      if (!$chip || $chip.depth < 2 || $chip.node(-1).type.name !== 'taskItem' || $chip.index(-1) !== 0) {
        continue;
      }
      const pos = $chip.before(-1);
      ties.set(pos, ties.has(pos) ? null : { chip, pos, node: $chip.node(-1) });
    }
    const seen = new Set<string>();

    return [...ties.values()]
      .filter((tie) => tie !== null)
      .sort((a, b) => a.pos - b.pos)
      .filter(({ chip: { id } }) => !seen.has(id) && seen.add(id));
  }

  private paint({ chip: { provider, id, state }, pos }: Tie, { stored, changedAt, wants }: Tick): void {
    const item = this.view.nodeDOM(pos);
    const box = item instanceof HTMLElement ? item.querySelector<HTMLInputElement>(':scope > label > input') : null;
    if (!(item instanceof HTMLElement) || !box) {
      return;
    }
    const told = state.status === 'done' ? true : state.status === 'open' ? false : stored;
    const ticked = wants !== null || changedAt >= answeredAt(provider, 'task', id) ? stored : told;
    if (box.checked !== ticked) {
      box.checked = ticked;
    }
    if (item.dataset['checked'] !== String(ticked)) {
      item.dataset['checked'] = String(ticked);
    }
  }

  private wait(id: string, tick: Tick, done: boolean): void {
    tick.wants = done;
    tick.wait = setTimeout(() => void this.passOn(id, tick), TICK_WAIT);
    tick.provider.ticked?.(id, done);
  }

  /** Nothing is left for the host to hear of. */
  private settle(id: string, tick: Tick): void {
    if (tick.wants !== null) {
      tick.wants = null;
      tick.provider.ticked?.(id, null);
    }
  }

  private askLater(id: string, tick: Tick): void {
    clearTimeout(tick.asks);
    tick.asks = setTimeout(() => {
      const chip = this.options.chips().find((each) => each.id === id);
      if (chip) {
        doubtReference(chip.provider, 'task', id);
        chip.refresh();
      }
    }, OTHERS_WAIT);
  }

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'hidden') {
      this.passOnNow();
    }
  };

  /** The page may hear no more: what waits does not. */
  private readonly passOnNow = (): void => {
    this.ticks.forEach((tick, id) => {
      if (tick.wait !== undefined) {
        void this.passOn(id, tick);
      }
    });
  };

  private async passOn(id: string, tick: Tick): Promise<void> {
    clearTimeout(tick.wait);
    tick.wait = undefined;
    const done = tick.wants;
    // One at a time, in the order they were pressed: the next goes as this one is through.
    if (done === null || tick.sending) {
      return;
    }
    const chip = this.options.chips().find((each) => each.id === id);
    if (!chip || done === (chip.state.status === 'done')) {
      this.settle(id, tick);

      return;
    }
    const { provider } = tick;
    tick.sending = true;
    let error: unknown = null;
    try {
      const answer = await provider.setDone?.(id, done);
      rememberReference(provider, 'task', id, answer, done ? 'done' : 'open');
    } catch (reason) {
      error = reason ?? new Error('Refused');
    }
    tick.sending = false;
    const last = tick.wants === done;
    if (last) {
      this.settle(id, tick);
    }
    if (this.options.editor.isDestroyed) {
      return;
    }
    this.options.chips().forEach((each) => each.refresh());
    if (last) {
      if (error !== null) {
        this.putBack(id, tick, done);
        this.say(id, error);
      }
    } else if (tick.wait === undefined) {
      // Pressed again meanwhile, and waited for already.
      void this.passOn(id, tick);
    }
    this.look(null);
  }

  /** The host could not: the document says again what the task is. */
  private putBack(id: string, tick: Tick, done: boolean): void {
    const { editor } = this.options;
    tick.changedAt = -Infinity;
    const back = () => {
      const tie = this.ties().find(({ chip }) => chip.id === id);
      // Pressed again since, or not theirs to change any more: drawn as the task is, all the same.
      if (!tie || !editor.isEditable || tick.wants !== null || tie.node.attrs['checked'] !== done) {
        return;
      }
      tick.stored = !done;
      this.view.dispatch(
        this.view.state.tr
          .setNodeMarkup(tie.pos, undefined, { ...tie.node.attrs, checked: !done })
          .setMeta('addToHistory', false),
      );
    };
    if (this.view.composing) {
      afterComposition(editor, back);
    } else {
      back();
    }
  }

  private say(id: string, error: unknown): void {
    const { notify, open } = this.options;
    const t = this.options.translate();
    const name = (error as { name?: unknown }).name;
    if (name === 'InvalidStateError') {
      notify({
        text: t('rich-editor.todo-task-elsewhere', 'This task can only be changed on its own page.'),
        undo: false,
        ...(open && { action: { label: t('rich-editor.chip-open', 'Open'), run: () => open(id) } }),
      });
    } else {
      notify({
        text:
          name === 'NotAllowedError'
            ? t('rich-editor.todo-task-not-allowed', "You can't change this task.")
            : t('rich-editor.todo-task-failed', "Couldn't update the task. Check your connection and try again."),
        undo: false,
      });
    }
  }
}

/** Keeps an editor's to-dos in step with the tasks made of them (OwnTodos), from its first such task on. */
export function ownTodos(options: OwnTodosOptions): Pick<OwnTodos, 'destroy' | 'draw'> {
  return new OwnTodos(options);
}
