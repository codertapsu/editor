import { createSchemaExtensions } from '@codertapsu/editor-core';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import { GapCursor } from '@tiptap/pm/gapcursor';
import type { Command } from '@tiptap/pm/state';

import { LeaveBlock } from './leave-block.js';
import { withoutGapCursor } from './no-gap-cursor.js';
import { addStepBelow, deleteStep, insertSteps, moveStep, stepAt, StepKeys, stepState } from './steps.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const step = (title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'step',
  content: [{ type: 'stepTitle', content: title ? [text(title)] : [] }, ...(body.length > 0 ? body : [p()])],
});
const steps = (...items: JSONContent[]): JSONContent => ({ type: 'steps', content: items });

describe('steps', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  /**
   * An editor as the note's: the keys right after the schema, so the lists'
   * and Tiptap's Enter come after. The fixtures end in a line of text, or
   * Tiptap's TrailingNode would add an empty one after the steps.
   */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions({ extend: { step: withoutGapCursor } }), StepKeys, LeaveBlock],
      content: { type: 'doc', content },
    });
  };
  const run = (command: Command) =>
    editor.commands.command(({ state, dispatch }: CommandProps) => command(state, dispatch));
  const press = (key: string, init: KeyboardEventInit = {}) =>
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  /** The position `offset` characters into the `nth` textblock reading `value`. */
  const at = (value: string, offset = 0, nth = 0): number => {
    let found = -1;
    let seen = 0;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        if (seen === nth) {
          found = pos + 1 + offset;
        }
        seen += 1;
      }
      return found < 0;
    });
    return found;
  };
  /** The document as lines: each step as "n. title | its lines", other blocks as their text. */
  const outline = (): string[] =>
    ((editor.getJSON() as JSONContent).content ?? []).flatMap((block) =>
      block.type === 'steps'
        ? (block.content ?? []).map(
            (item, index) =>
              `${index + 1}. ${item.content?.[0]?.content?.[0]?.text ?? ''} | ${(item.content ?? [])
                .slice(1)
                .map((line) => line.content?.[0]?.text ?? '')
                .join(' / ')}`,
          )
        : [`${block.type}: ${block.content?.[0]?.text ?? ''}`],
    );
  /** Where the caret is: its textblock's type and text. */
  const caret = () => {
    const { $from } = editor.state.selection;
    return `${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('finds the step from its title or its text, and nothing outside', () => {
    create(steps(step('Một', p('Làm')), step('Hai')), p('Sau'));
    editor.commands.setTextSelection(at('Làm', 1));
    expect(stepAt(editor.state)?.index).toBe(0);
    editor.commands.setTextSelection(at('Hai', 1));
    expect(stepAt(editor.state)?.index).toBe(1);
    editor.commands.setTextSelection(at('Sau', 1));
    expect(stepAt(editor.state)).toBeNull();
  });

  it('inserts steps on an empty line in one undo step, the caret in the first title', () => {
    create(p('Trước'), p(), p('Sau'));
    editor.commands.setTextSelection(at('', 0, 0));
    insertSteps(editor.chain().focus()).run();

    expect(outline()).toEqual(['paragraph: Trước', '1.  | ', 'paragraph: Sau']);
    expect(caret()).toBe('stepTitle: @0');
    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
  });

  it('inserts steps after a line with text, never splitting it, the caret in the first title', () => {
    create(p('Trước'), p('Sau'));
    editor.commands.setTextSelection(at('Trước', 2));
    insertSteps(editor.chain().focus()).run();

    expect(outline()).toEqual(['paragraph: Trước', '1.  | ', 'paragraph: Sau']);
    expect(caret()).toBe('stepTitle: @0');
  });

  it('adds a step below, the caret in its title', () => {
    create(steps(step('Một', p('Làm')), step('Hai')), p('Sau'));
    editor.commands.setTextSelection(at('Làm', 1));
    run(addStepBelow);

    expect(outline()).toEqual(['1. Một | Làm', '2.  | ', '3. Hai | ', 'paragraph: Sau']);
    expect(caret()).toBe('stepTitle: @0');
  });

  it('moves a step up and down by moving its neighbour, the caret staying in it, one undo step each', () => {
    create(steps(step('Một'), step('Hai', p('Làm')), step('Ba')), p('Sau'));
    editor.commands.setTextSelection(at('Làm', 2));
    expect(stepState(editor.state)).toEqual({ canMoveUp: true, canMoveDown: true });

    run(moveStep(-1));
    expect(outline()).toEqual(['1. Hai | Làm', '2. Một | ', '3. Ba | ', 'paragraph: Sau']);
    expect(caret()).toBe('paragraph: Làm@2');
    expect(stepState(editor.state)).toEqual({ canMoveUp: false, canMoveDown: true });
    expect(run(moveStep(-1))).toBe(false);

    run(moveStep(1));
    run(moveStep(1));
    expect(outline()).toEqual(['1. Một | ', '2. Ba | ', '3. Hai | Làm', 'paragraph: Sau']);
    expect(stepState(editor.state)).toEqual({ canMoveUp: true, canMoveDown: false });
    editor.commands.undo();
    expect(outline()).toEqual(['1. Một | ', '2. Hai | Làm', '3. Ba | ', 'paragraph: Sau']);
  });

  it('deletes a step, and the last one with its block', () => {
    create(steps(step('Một'), step('Hai')), p('Sau'));
    editor.commands.setTextSelection(at('Một', 1));
    run(deleteStep);
    expect(outline()).toEqual(['1. Hai | ', 'paragraph: Sau']);
    expect(caret()).toBe('stepTitle: Hai@0');

    run(deleteStep);
    expect(outline()).toEqual(['paragraph: ', 'paragraph: Sau']);
    expect(caret()).toBe('paragraph: @0');
  });

  it('never stops an arrow on a gap before a step’s title, as it would by default', () => {
    const blocks = [p('Trước'), steps(step('Một'), step('Hai')), p('Sau')];
    /** An ArrowDown from the end of the line above (jsdom lays nothing out): whether it stopped on a gap. */
    const stopsOnGap = () => {
      editor.view.endOfTextblock = () => true;
      editor.commands.setTextSelection(at('Trước', 5));
      press('ArrowDown');
      return editor.state.selection instanceof GapCursor;
    };
    create(...blocks);
    expect(stopsOnGap()).toBe(false);
    editor.destroy();

    // Without the setting, it stops on the gap before the first title.
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), StepKeys, LeaveBlock],
      content: { type: 'doc', content: blocks },
    });
    expect(stopsOnGap()).toBe(true);
  });

  describe('Enter', () => {
    it('in a title goes to the step’s empty first line, or opens one above its text', () => {
      create(steps(step('Một'), step('Hai', p('Làm'))), p('Sau'));
      editor.commands.setTextSelection(at('Một', 3));
      press('Enter');
      expect(caret()).toBe('paragraph: @0');
      expect(outline()).toEqual(['1. Một | ', '2. Hai | Làm', 'paragraph: Sau']);

      editor.commands.setTextSelection(at('Hai', 3));
      press('Enter');
      expect(outline()).toEqual(['1. Một | ', '2. Hai |  / Làm', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('in the middle of a title takes the rest of it down', () => {
      create(steps(step('Chuẩn bị', p('Làm'))), p('Sau'));
      editor.commands.setTextSelection(at('Chuẩn bị', 6));
      press('Enter');

      expect(outline()).toEqual(['1. Chuẩn  | bị / Làm', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: bị@0');
    });

    it('on an empty last line starts the next step, and a second Enter leaves the block', () => {
      create(steps(step('Một', p('Làm'), p())), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Enter');
      expect(outline()).toEqual(['1. Một | Làm', '2.  | ', 'paragraph: Sau']);
      expect(caret()).toBe('stepTitle: @0');

      press('Enter');
      expect(outline()).toEqual(['1. Một | Làm', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('in an empty step’s title before the last only goes down to its line', () => {
      create(steps(step(''), step('Hai')), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Enter');

      expect(outline()).toEqual(['1.  | ', '2. Hai | ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('in the only step, empty, leaves an empty line where the block was', () => {
      create(p('Trước'), steps(step('')), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Enter');

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('is the editor’s own in a line with text, and in a list inside a step', () => {
      create(
        steps(
          step('Một', p('Làm'), {
            type: 'bulletList',
            content: [{ type: 'listItem', content: [p('Ý')] }],
          }),
        ),
        p('Sau'),
      );
      editor.commands.setTextSelection(at('Làm', 3));
      press('Enter');
      expect(outline()).toEqual(['1. Một | Làm /  / ', 'paragraph: Sau']);

      editor.commands.setTextSelection(at('Ý', 1));
      press('Enter');
      const list = (editor.getJSON() as JSONContent).content?.[0]?.content?.[0]?.content?.[3];
      expect(list?.type).toBe('bulletList');
      expect(list?.content).toHaveLength(2);
    });
  });

  describe('Mod-Enter', () => {
    it('leaves the block from anywhere in it, for a line just after it', () => {
      create(steps(step('Một', p('Làm')), step('Hai')), p('Sau'));
      editor.commands.setTextSelection(at('Làm', 1));
      press('Enter', { ctrlKey: true });

      expect(outline()).toEqual(['1. Một | Làm', '2. Hai | ', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('takes the empty line already after the block', () => {
      create(steps(step('Một')), p());
      editor.commands.setTextSelection(at('Một', 1));
      press('Enter', { ctrlKey: true });

      expect(outline()).toEqual(['1. Một | ', 'paragraph: ']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('leaves code to its own Mod-Enter, and text outside steps to its line break', () => {
      create(steps(step('Một', { type: 'codeBlock', content: [text('a')] })), p('Sau'));
      editor.commands.setTextSelection(at('a', 1));
      press('Enter', { ctrlKey: true });
      // Code's own: a line after the code, still in the step.
      expect(outline()[0]).toBe('1. Một | a / ');
      expect(stepAt(editor.state)?.index).toBe(0);

      // Outside steps, Mod-Enter is still the editor's line break.
      editor.commands.setTextSelection(at('Sau', 1));
      press('Enter', { ctrlKey: true });
      const after = (editor.getJSON() as JSONContent).content?.at(-1);
      expect(after?.content?.map((node) => node.type)).toEqual(['text', 'hardBreak', 'text']);
    });
  });

  describe('Backspace', () => {
    it('at the start of an empty step’s title deletes it, back to the end of the step before', () => {
      create(steps(step('Một', p('Làm')), step('')), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Backspace');

      expect(outline()).toEqual(['1. Một | Làm', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: Làm@3');
    });

    it('keeps a step with anything written in it, whose title never joins the step before', () => {
      create(steps(step('Một'), step('', p('Làm'))), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Backspace');

      expect(outline()).toEqual(['1. Một | ', '2.  | Làm', 'paragraph: Sau']);
    });

    it('takes the block with its only step, when empty', () => {
      create(p('Trước'), steps(step('')), p('Sau'));
      editor.commands.setTextSelection(at('', 0, 0));
      press('Backspace');

      expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);
    });
  });
});
