import { type ChainedCommands, Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { type Command, type EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';

import { insertBlock } from './insert-block.js';
import { caretAfter } from './leave-block.js';

/** The step the selection is in (the innermost), its block of steps, and its place among them. */
export function stepAt(state: EditorState): {
  steps: { node: ProseMirrorNode; pos: number };
  step: { node: ProseMirrorNode; pos: number };
  index: number;
} | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 1; depth -= 1) {
    if ($from.node(depth).type.name === 'step' && $from.node(depth - 1).type.name === 'steps') {
      return {
        steps: { node: $from.node(depth - 1), pos: $from.before(depth - 1) },
        step: { node: $from.node(depth), pos: $from.before(depth) },
        index: $from.index(depth - 1),
      };
    }
  }

  return null;
}

/** A new step: an empty title over an empty line. Null without the schema's steps. */
function newStep(schema: Schema): ProseMirrorNode | null {
  const { step, stepTitle, paragraph } = schema.nodes;

  return step && stepTitle && paragraph ? step.create(null, [stepTitle.create(), paragraph.create()]) : null;
}

/** A step with an empty title over one empty line: nothing written in it yet. */
function isEmptyStep(step: ProseMirrorNode): boolean {
  const body = step.childCount === 2 ? step.child(1) : null;

  return step.firstChild?.content.size === 0 && body?.type.name === 'paragraph' && body.content.size === 0;
}

/** Where the title of the step at `index` of the steps at `stepsPos` starts its text, in `doc`. */
function titleStart(doc: ProseMirrorNode, stepsPos: number, index: number): number {
  const steps = doc.nodeAt(stepsPos);
  let pos = stepsPos + 1;
  for (let i = 0; i < index && steps && i < steps.childCount; i += 1) {
    pos += steps.child(i).nodeSize;
  }

  return pos + 2;
}

/** The end of the last textblock in the node at `pos` of `doc`: where a caret goes back to. */
function lastTextEnd(doc: ProseMirrorNode, pos: number): number {
  const node = doc.nodeAt(pos);
  let end = pos + 1;
  node?.descendants((child, offset) => {
    if (child.isTextblock) {
      end = pos + 1 + offset + 1 + child.content.size;
    }
  });

  return end;
}

/**
 * Steps where the caret is, its first step's title ready to write: one undo
 * step. As the "+" sheet's and "/"'s other blocks, it takes an empty line's
 * place, else goes after the line.
 */
export function insertSteps(chain: ChainedCommands): ChainedCommands {
  return insertBlock(
    chain,
    { type: 'steps', content: [{ type: 'step', content: [{ type: 'stepTitle' }, { type: 'paragraph' }] }] },
    // Into the steps, the step, its title.
    (tr, pos) => tr.setSelection(TextSelection.create(tr.doc, pos + 3)),
  );
}

/** A new step after this one, the caret in its title: one undo step. */
export const addStepBelow: Command = (state, dispatch) => {
  const at = stepAt(state);
  const fresh = newStep(state.schema);
  if (!at || !fresh) {
    return false;
  }
  if (dispatch) {
    const pos = at.step.pos + at.step.node.nodeSize;
    const tr = state.tr.insert(pos, fresh);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
  }

  return true;
};

/**
 * A new step after the last of the steps at `stepsPos`, the caret in its
 * title: one undo step. "＋ Add step" after the steps runs it (AddButtons).
 */
export function addLastStep(stepsPos: number): Command {
  return (state, dispatch) => {
    const steps = state.doc.nodeAt(stepsPos);
    const fresh = newStep(state.schema);
    if (steps?.type.name !== 'steps' || !fresh) {
      return false;
    }
    if (dispatch) {
      const pos = stepsPos + steps.nodeSize - 1;
      const tr = state.tr.insert(pos, fresh);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView());
    }

    return true;
  };
}

/**
 * Moves the step before (-1) or after (1) its neighbour: one undo step. As
 * the dock's block moves do (moveBlock), the neighbour goes around the
 * step, so the step's own positions only shift: the selection, undo and a
 * collaborator's caret in it keep their place. False at either end, so it
 * doubles as the button's "can it move" check.
 */
export const moveStep =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    const at = stepAt(state);
    const neighbour = at ? at.steps.node.maybeChild(at.index + direction) : null;
    if (!at || !neighbour) {
      return false;
    }
    if (dispatch) {
      const start = at.step.pos;
      const end = start + at.step.node.nodeSize;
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

/**
 * The steps without the step at `index`, the caret in the title now in its
 * place (the next step, else the one before). The only step takes the
 * whole block with it, a line in its place.
 */
function withoutStep(state: EditorState, at: NonNullable<ReturnType<typeof stepAt>>): Transaction | null {
  const paragraph = state.schema.nodes['paragraph'];
  if (at.steps.node.childCount === 1) {
    if (!paragraph) {
      return null;
    }
    const tr = state.tr.replaceWith(at.steps.pos, at.steps.pos + at.steps.node.nodeSize, paragraph.create());

    return tr.setSelection(TextSelection.create(tr.doc, at.steps.pos + 1));
  }
  const tr = state.tr.delete(at.step.pos, at.step.pos + at.step.node.nodeSize);
  const index = Math.min(at.index, at.steps.node.childCount - 2);

  return tr.setSelection(TextSelection.create(tr.doc, titleStart(tr.doc, at.steps.pos, index)));
}

/** Deletes the step, the block with it when it is the only one: one undo step. */
export const deleteStep: Command = (state, dispatch) => {
  const at = stepAt(state);
  const tr = at ? withoutStep(state, at) : null;
  if (!tr) {
    return false;
  }
  dispatch?.(tr.scrollIntoView());

  return true;
};

/**
 * Enter in steps, as Yoopta's moved from a title on and Google Docs' lists
 * leave themselves:
 * - in a title, it goes to the step's text: its empty first line, else a new
 *   one; in the middle of a title, the rest of it goes down with it;
 * - on an empty last line of a step's text, it starts the next step;
 * - in the empty title of an empty last step, it leaves the block: the empty
 *   step goes, and the caret goes to a line just after the steps (the whole
 *   block goes if that step was its only one).
 * Anything else is the editor's own Enter: a line in the step's text.
 */
export const stepsEnter: Command = (state, dispatch) => {
  const { selection } = state;
  const at = stepAt(state);
  if (!at || !selection.empty) {
    return false;
  }
  const { $from } = selection;
  const { step, steps, index } = at;
  const last = index === steps.node.childCount - 1;

  if ($from.parent.type.name === 'stepTitle') {
    if (last && isEmptyStep(step.node)) {
      const paragraph = state.schema.nodes['paragraph'];
      if (steps.node.childCount === 1 && paragraph) {
        // Its only step: the block goes, a line in its place.
        const tr = state.tr.replaceWith(steps.pos, steps.pos + steps.node.nodeSize, paragraph.create());
        dispatch?.(tr.setSelection(TextSelection.create(tr.doc, steps.pos + 1)).scrollIntoView());

        return true;
      }
      const tr = caretAfter(state.tr.delete(step.pos, step.pos + step.node.nodeSize), steps.pos);
      if (tr) {
        dispatch?.(tr);
      }

      return Boolean(tr);
    }
    const titleEnd = step.pos + 1 + (step.node.firstChild?.nodeSize ?? 0);
    if ($from.parentOffset === $from.parent.content.size) {
      const first = step.node.maybeChild(1);
      if (first?.type.name === 'paragraph' && first.content.size === 0) {
        dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, titleEnd + 1)).scrollIntoView());

        return true;
      }
      const paragraph = state.schema.nodes['paragraph'];
      if (!paragraph) {
        return false;
      }
      const tr = state.tr.insert(titleEnd, paragraph.create());
      dispatch?.(tr.setSelection(TextSelection.create(tr.doc, titleEnd + 1)).scrollIntoView());

      return true;
    }
    // In the middle: the rest of the title becomes the text's first line.
    const paragraph = state.schema.nodes['paragraph'];
    if (!paragraph) {
      return false;
    }
    const tr = state.tr.split($from.pos, 1, [{ type: paragraph }]);
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2)).scrollIntoView());

    return true;
  }

  // An empty line, the last of the step's own text: the next step.
  const emptyLastLine =
    $from.parent.type.name === 'paragraph' &&
    $from.parent.content.size === 0 &&
    $from.node(-1) === step.node &&
    $from.index(-1) === step.node.childCount - 1;
  const fresh = newStep(state.schema);
  if (emptyLastLine && fresh) {
    // The empty line goes, unless it is the step's only one.
    const lineCount = step.node.childCount - 1;
    const tr = lineCount > 1 ? state.tr.delete($from.before(), $from.after()) : state.tr;
    const stepEnd = tr.mapping.map(step.pos + step.node.nodeSize);
    tr.insert(stepEnd, fresh);
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, stepEnd + 2)).scrollIntoView());

    return true;
  }

  return false;
};

/**
 * Backspace at the start of an empty step's title deletes the step, and the
 * caret goes back to the end of the step before (or to the title of the
 * one after, the first step gone). Yoopta deleted a step with its content;
 * here a step with anything written in it stays: its isolated title never
 * joins the step before either.
 */
export const stepsBackspace: Command = (state, dispatch) => {
  const { selection } = state;
  const at = stepAt(state);
  if (
    !at ||
    !selection.empty ||
    selection.$from.parent.type.name !== 'stepTitle' ||
    selection.$from.parentOffset !== 0 ||
    !isEmptyStep(at.step.node)
  ) {
    return false;
  }
  const tr = withoutStep(state, at);
  if (!tr) {
    return false;
  }
  if (at.index > 0 && at.steps.node.childCount > 1) {
    // Back to the end of the step before, which keeps its place.
    let previous = at.steps.pos + 1;
    for (let i = 0; i < at.index - 1; i += 1) {
      previous += at.steps.node.child(i).nodeSize;
    }
    tr.setSelection(TextSelection.create(tr.doc, lastTextEnd(tr.doc, previous)));
  }
  dispatch?.(tr.scrollIntoView());

  return true;
};

/**
 * Enter and Backspace in steps (stepsEnter, stepsBackspace). Its place in
 * the editor's extensions puts it after the suggestion lists, which keep
 * their Enter, and before the lists' and Tiptap's own.
 */
export const StepKeys = Extension.create({
  name: 'zreStepKeys',

  addKeyboardShortcuts() {
    const run = (command: Command) => () =>
      this.editor.commands.command(({ state, dispatch }) => command(state, dispatch));

    return { Enter: run(stepsEnter), Backspace: run(stepsBackspace) };
  },
});

/** The step the caret is in, as the dock shows it: whether it can move up or down. Null outside steps. */
export function stepState(state: EditorState): { canMoveUp: boolean; canMoveDown: boolean } | null {
  return stepAt(state) ? { canMoveUp: moveStep(-1)(state), canMoveDown: moveStep(1)(state) } : null;
}
