import { chipAsText } from '@codertapsu/editor-core';
import {
  findPassage,
  keepPassage,
  type KeptPassage,
  liveMarkOf,
  PassageText,
  type TextRun,
} from '@codertapsu/editor-render/comments';
import type { Editor, EditorEvents } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { LivePassages } from '../models/live-passages.model.js';
import type { PassageMarks } from '../models/passage-marks.model.js';

import { afterComposition } from './after-composition.js';
import { commentLayer } from './comment-layer.js';
import { openSectionsAround } from './open-sections.js';
import { createStore, type Store } from './store.js';
import { showTab } from './tabs.js';

export interface Place {
  from: number;
  to: number;
}

/** How long after a change a passage nobody found is looked for again. */
const LOOK_AGAIN = 1_000;

const texts = new WeakMap<ProseMirrorNode, PassageText<number>>();

/** The words of a document, as the read view has them (comment-marks), and where each is. */
export function editorText(doc: ProseMirrorNode): PassageText<number> {
  const known = texts.get(doc);
  if (known) {
    return known;
  }
  const lines: TextRun<number>[][] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return true;
    }
    const runs: TextRun<number>[] = [];
    node.forEach((child, offset) => {
      const at = pos + 1 + offset;
      if (child.isText) {
        runs.push({ text: child.text ?? '', place: (into) => at + into });
      } else {
        // A chip by the words it stands for, whole; a line break as a space.
        const text = child.type.name === 'mention' ? chipAsText(child.attrs) : ' ';
        runs.push({ text, place: (into) => (into === 0 ? at : at + child.nodeSize), whole: true });
      }
    });
    lines.push(runs);

    return false;
  });
  const read = new PassageText<number>(lines);
  texts.set(doc, read);

  return read;
}

const liveOf = (editor: Editor): LivePassages | undefined =>
  (editor.storage as unknown as { zreLivePassages?: LivePassages }).zreLivePassages;

/** A passage of an editor's document, as a comment keeps it; null where it has no words. */
export function passageOf(editor: Editor, { from, to }: Place): KeptPassage | null {
  const { state } = editor;
  const text = editorText(state.doc);
  const at = text.within((place) => place >= from && place < to);
  if (!at || text.text.slice(at.start, at.end).trim() === '') {
    return null;
  }

  return keepPassage(text.text, at.start, at.end, liveOf(editor)?.keep(state, from, to));
}

/** Where a comment's passage is now: by its place in the shared document, where it has one, else by its words. */
function placeOf(state: EditorState, live: LivePassages | undefined, kept: KeptPassage): Place | null {
  const mark = liveMarkOf(kept.anchor);
  const found = mark === null ? null : live?.find(state, mark);
  if (found) {
    return found;
  }
  const text = editorText(state.doc);
  const at = findPassage(text.text, kept);

  return at && text.range(at.start, at.end);
}

/**
 * Marks the commented passages in an editor's text, and says where each is:
 * found as they are shown, and followed from then on. In a shared document
 * each is found again after a change by its place there; else it moves with
 * the text. One that is gone is looked for by its words, a moment after.
 */
export class CommentPlaces implements PassageMarks {
  /** Where each is, by the comment's thread; one that is gone is not in it. */
  public readonly places: Store<ReadonlyMap<string, Place>> = createStore<ReadonlyMap<string, Place>>(new Map());
  public readonly found: Store<readonly string[]> = createStore<readonly string[]>([]);
  private shown: readonly (KeptPassage & { id: string })[] = [];
  /** A passage being commented on, not kept by anybody yet. */
  private pending: Place | null = null;
  private current: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopWaiting: (() => void) | null = null;

  public constructor(private readonly editor: Editor) {
    editor.on('transaction', this.changed);
  }

  public show(passages: readonly (KeptPassage & { id: string })[]): void {
    const known = this.places.get();
    this.shown = passages;
    const { state } = this.editor;
    const live = liveOf(this.editor);
    this.set(new Map(passages.map((each) => [each.id, known.get(each.id) ?? placeOf(state, live, each)])));
  }

  public point(id: string | null): void {
    this.current = id;
    this.draw();
  }

  public selected(): KeptPassage | null {
    return passageOf(this.editor, this.editor.state.selection);
  }

  public hold(passage: KeptPassage | null): void {
    this.pending = passage && placeOf(this.editor.state, liveOf(this.editor), passage);
    this.draw();
  }

  /**
   * Opens the closed sections around it, chooses the tabs it is in, and scrolls it to the middle of the screen, the
   * selection left where it is: a tabs block shows the selection's own tab while that is in it.
   */
  public reveal(id: string): void {
    const { view } = this.editor;
    const from = (): number | undefined => this.places.get().get(id)?.from;
    const start = from();
    if (start === undefined) {
      return;
    }
    openSectionsAround(view, start);
    const $from = view.state.doc.resolve(from() ?? start);
    for (let depth = 1; depth < $from.depth; depth += 1) {
      if ($from.node(depth).type.name === 'tabs') {
        showTab($from.before(depth), $from.index(depth))(view.state, view.dispatch, view);
      }
    }
    const { node } = view.domAtPos(from() ?? start);
    const element = node instanceof Element ? node : node.parentElement;
    element?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }

  public destroy(): void {
    clearTimeout(this.timer);
    this.stopWaiting?.();
    this.editor.off('transaction', this.changed);
    this.shown = [];
    this.pending = null;
    if (!this.editor.isDestroyed) {
      this.set(new Map());
    }
  }

  private readonly changed = ({ transaction, appendedTransactions }: EditorEvents['transaction']): void => {
    const steps = [transaction, ...appendedTransactions];
    if (!steps.some(({ docChanged }) => docChanged)) {
      return;
    }
    const moved = (place: Place | null | undefined): Place | null => {
      if (!place) {
        return null;
      }
      const [from, to] = steps.reduce(
        ([start, end], { mapping }) => [mapping.map(start, 1), mapping.map(end, -1)],
        [place.from, place.to],
      );

      return from !== undefined && to !== undefined && from < to ? { from, to } : null;
    };
    const live = liveOf(this.editor);
    const known = this.places.get();
    this.pending = moved(this.pending);
    const next = new Map(
      this.shown.map(({ id, anchor }) => {
        const mark = liveMarkOf(anchor);

        return [id, (mark === null ? null : live?.find(this.editor.state, mark)) ?? moved(known.get(id))] as const;
      }),
    );
    this.set(next);
    if (next.size > this.places.get().size) {
      clearTimeout(this.timer);
      this.timer = setTimeout(this.lookAgain, LOOK_AGAIN);
    }
  };

  private readonly lookAgain = (): void => {
    if (this.editor.isDestroyed || this.editor.view.composing) {
      return;
    }
    const known = this.places.get();
    const live = liveOf(this.editor);
    this.set(
      new Map(this.shown.map((each) => [each.id, known.get(each.id) ?? placeOf(this.editor.state, live, each)])),
    );
  };

  private set(places: ReadonlyMap<string, Place | null | undefined>): void {
    const found = new Map([...places].filter((each): each is [string, Place] => Boolean(each[1])));
    const before = this.places.get();
    const same =
      found.size === before.size &&
      [...found].every(([id, { from, to }]) => before.get(id)?.from === from && before.get(id)?.to === to);
    if (!same) {
      this.places.set(found);
      const order = [...found].sort(([, a], [, b]) => a.from - b.from || a.to - b.to).map(([id]) => id);
      const known = this.found.get();
      if (order.length !== known.length || order.some((id, index) => id !== known[index])) {
        this.found.set(order);
      }
    }
    this.draw();
  }

  /** Drawn anew over a word being composed, a mark could cut into it: until it ends, the marks move with the text. */
  private draw(): void {
    const { view, state } = this.editor;
    if (view.composing) {
      this.stopWaiting ??= afterComposition(this.editor, () => {
        this.stopWaiting = null;
        this.draw();
      });

      return;
    }
    const mark = ({ from, to }: Place, comment: string | null, strong: boolean) =>
      Decoration.inline(
        from,
        to,
        { class: strong ? 'zre-comment zre-comment--current' : 'zre-comment' },
        { ...(comment !== null && { comment }) },
      );
    const marks = [...this.places.get()].map(([id, place]) => mark(place, id, id === this.current));
    if (this.pending) {
      marks.push(mark(this.pending, null, true));
    }
    commentLayer.draw(view, marks.length > 0 ? DecorationSet.create(state.doc, marks) : DecorationSet.empty);
  }
}
