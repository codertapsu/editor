import { createSchemaExtensions } from '@codertapsu/editor-core';
import { type CommandProps, Editor, type JSONContent } from '@tiptap/core';
import { GapCursor } from '@tiptap/pm/gapcursor';
import type { Command } from '@tiptap/pm/state';

import { LeaveBlock } from './leave-block.js';
import { withoutGapCursor } from './no-gap-cursor.js';
import { StepKeys } from './steps.js';
import {
  addTab,
  deleteTab,
  insertTabs,
  isCodeGroup,
  moveTab,
  shownTab,
  showTab,
  tabAt,
  TabKeys,
  tabState,
  TabsView,
} from './tabs.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const code = (value = '', language: string | null = null): JSONContent => ({
  type: 'codeBlock',
  attrs: { language },
  content: value ? [text(value)] : [],
});
const tab = (title: string, ...panel: JSONContent[]): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: title ? [text(title)] : [] }, ...(panel.length > 0 ? panel : [p()])],
});
const tabs = (...items: JSONContent[]): JSONContent => ({ type: 'tabs', content: items });

describe('tabs', () => {
  let editor: Editor;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  /** An editor as the note's: the block keys right after the schema. The fixtures end in a line of text. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { step: withoutGapCursor, tab: withoutGapCursor } }),
        StepKeys,
        TabKeys,
        LeaveBlock,
        TabsView.configure({ names: () => ({ tab: 'Thẻ {{ number }}' }) }),
      ],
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
  const doc = () => editor.getJSON() as JSONContent;
  /** Each tabs block as "title | its panel's lines", tabs separated by " ‖ "; other blocks by type and text. */
  const outline = (): string[] =>
    (doc().content ?? []).map((block) =>
      block.type === 'tabs'
        ? (block.content ?? [])
            .map(
              (item) =>
                `${item.content?.[0]?.content?.[0]?.text ?? ''} | ${(item.content ?? [])
                  .slice(1)
                  .map((line) => `${line.type === 'codeBlock' ? 'code:' : ''}${line.content?.[0]?.text ?? ''}`)
                  .join(' / ')}`,
            )
            .join(' ‖ ')
        : `${block.type}: ${block.content?.[0]?.text ?? ''}`,
    );
  const caret = () => {
    const { $from } = editor.state.selection;
    return `${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };
  /** Which tabs show, in the editor's DOM: the titles of the tabs marked shown. */
  const shown = () =>
    Array.from(
      editor.view.dom.querySelectorAll('.zre-tab--active > [data-type="tab-title"]'),
      (title) => title.textContent,
    );

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
  });

  it('finds the tab from its title or its panel, and tells a code group from plain tabs', () => {
    create(
      tabs(tab('Một', p('Trong một')), tab('Hai')),
      tabs(tab('a.ts', code('a;')), tab('b.ts', code('b;'))),
      p('Sau'),
    );
    editor.commands.setTextSelection(at('Trong một', 2));
    expect(tabAt(editor.state)?.index).toBe(0);
    editor.commands.setTextSelection(at('Hai', 1));
    expect(tabAt(editor.state)?.index).toBe(1);
    editor.commands.setTextSelection(at('Sau', 1));
    expect(tabAt(editor.state)).toBeNull();

    const [plain, group] = (doc().content ?? []).slice(0, 2);
    expect(isCodeGroup(editor.schema.nodeFromJSON(plain))).toBe(false);
    expect(isCodeGroup(editor.schema.nodeFromJSON(group))).toBe(true);
  });

  describe('which tab shows', () => {
    it('is the first, then the one holding the caret, wherever an arrow puts it, never a hidden one', () => {
      create(p('Trước'), tabs(tab('Một', p('Trong một')), tab('Hai', p('Trong hai'))), p('Sau'));
      expect(shown()).toEqual(['Một']);

      // Into the second tab's panel, hidden until now: it shows.
      editor.commands.setTextSelection(at('Trong hai', 1));
      expect(shown()).toEqual(['Hai']);
      expect(shownTab(editor.state, at('Trước', 5) + 1, editor.state.doc.child(1))).toBe(1);
    });

    it('never stops an arrow on a gap before a tab’s title, as it would by default', () => {
      const blocks = [p('Trước'), tabs(tab('Một', p('Trong một')), tab('Hai')), p('Sau')];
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
        extensions: [...createSchemaExtensions(), TabKeys, LeaveBlock],
        content: { type: 'doc', content: blocks },
      });
      expect(stopsOnGap()).toBe(true);
    });

    it('stays where it was when the caret leaves, through changes before the block', () => {
      create(p('Trước'), tabs(tab('Một'), tab('Hai', p('Trong hai'))), p('Sau'));
      editor.commands.setTextSelection(at('Trong hai', 1));
      editor.commands.setTextSelection(at('Sau', 1));
      expect(shown()).toEqual(['Hai']);

      editor.chain().setTextSelection(at('Trước', 0)).insertContent('Thêm ').run();
      expect(shown()).toEqual(['Hai']);
    });

    it('is each block’s own, and never written: the document is the same whichever shows', () => {
      create(tabs(tab('A1'), tab('A2', p('a2'))), tabs(tab('B1'), tab('B2', p('b2'))), p('Sau'));
      const before = editor.state.doc;
      editor.commands.setTextSelection(at('a2', 1));
      editor.commands.setTextSelection(at('B1', 1));

      expect(shown()).toEqual(['A2', 'B1']);
      expect(editor.state.doc.eq(before)).toBe(true);
    });

    it('is one chosen without the selection (showTab), never over the caret’s, nothing written', () => {
      create(
        p('Trước'),
        tabs(tab('Một', p('Trong một')), tab('Hai', tabs(tab('Ba', p('Trong ba')), tab('Bốn', p('Trong bốn'))))),
        tabs(tab('Năm', p('Trong năm')), tab('Sáu', p('Trong sáu'))),
        p('Sau'),
      );
      // Where each tabs block starts now: read again after a change moves them.
      const blocks = (): number[] => {
        const found: number[] = [];
        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === 'tabs') {
            found.push(pos);
          }
        });
        return found;
      };
      const [outer = -1, inner = -1] = blocks();
      editor.commands.setTextSelection(at('Trước', 1));
      const before = editor.state.doc;
      let transactions = 0;
      editor.on('transaction', () => {
        transactions += 1;
      });

      // Each block it is asked to, in one transaction; the selection and the document as they were.
      editor
        .chain()
        .command(({ state, dispatch }) => showTab(outer, 1)(state, dispatch))
        .command(({ state, dispatch }) => showTab(inner, 1)(state, dispatch))
        .run();
      expect(transactions).toBe(1);
      expect(shown()).toEqual(['Hai', 'Bốn', 'Năm']);
      expect(caret()).toBe('paragraph: Trước@1');
      expect(editor.state.doc).toBe(before);
      // Kept through a change before the blocks.
      editor.commands.insertContentAt(1, 'x');
      expect(shown()).toEqual(['Hai', 'Bốn', 'Năm']);

      // A block holding the selection shows the selection's tab.
      const last = blocks()[2] ?? -1;
      editor.commands.setTextSelection(at('Trong năm', 1));
      expect(run(showTab(last, 1))).toBe(true);
      expect(shown()).toEqual(['Hai', 'Bốn', 'Năm']);
      // Only a tab the block has, at a position that holds tabs.
      expect(run(showTab(last, 2))).toBe(false);
      expect(run(showTab(last, -1))).toBe(false);
      expect(run(showTab(at('Sau'), 0))).toBe(false);
    });

    it('names an untitled tab by its number, and marks a code group', () => {
      create(tabs(tab(''), tab('Hai')), tabs(tab('a.ts', code('a;')), tab('', code('b;'))), p('Sau'));
      const titles = Array.from(editor.view.dom.querySelectorAll('[data-type="tab-title"]'));

      expect(titles.map((title) => title.getAttribute('data-tab-name'))).toEqual(['Thẻ 1', null, null, 'Thẻ 2']);
      expect(
        Array.from(editor.view.dom.querySelectorAll('[data-type="tabs"]'), (block) =>
          block.classList.contains('zre-tabs--code'),
        ),
      ).toEqual([false, true]);
    });

    it('takes no part in deleting everything: hidden panels go with the rest', () => {
      create(p('Trước'), tabs(tab('Một', p('Trong một')), tab('Hai', p('Trong hai'))), p('Sau'));
      editor.chain().selectAll().deleteSelection().run();

      expect(editor.getText()).toBe('');
      expect(doc().content?.some((block) => block.type === 'tabs')).toBe(false);
    });
  });

  it('inserts tabs, or a code group, in one undo step, the caret in the first title', () => {
    create(p('Trước'), p(), p('Sau'));
    editor.commands.setTextSelection(at('', 0));
    insertTabs(editor.chain().focus(), false).run();
    expect(outline()).toEqual(['paragraph: Trước', ' |  ‖  | ', 'paragraph: Sau']);
    expect(caret()).toBe('tabTitle: @0');
    editor.commands.undo();
    expect(outline()).toEqual(['paragraph: Trước', 'paragraph: ', 'paragraph: Sau']);

    editor.commands.setTextSelection(at('', 0));
    insertTabs(editor.chain().focus(), true).run();
    expect(outline()[1]).toBe(' | code: ‖  | code:');
    expect(caret()).toBe('tabTitle: @0');
  });

  it('adds a tab after this one, shown, the caret in its title; in a code group over code in its language', () => {
    create(tabs(tab('Một'), tab('Hai')), tabs(tab('a.ts', code('a;', 'typescript'))), p('Sau'));
    editor.commands.setTextSelection(at('Một', 1));
    run(addTab);
    expect(outline()[0]).toBe('Một |  ‖  |  ‖ Hai | ');
    expect(caret()).toBe('tabTitle: @0');
    expect(shown()[0]).toBe('');

    editor.commands.setTextSelection(at('a.ts', 1));
    expect(tabState(editor.state)).toEqual({ canMoveLeft: false, canMoveRight: false, codeGroup: true });
    run(addTab);
    const group = doc().content?.[1];
    expect(group?.content?.[1]?.content?.[1]).toEqual({ type: 'codeBlock', attrs: { language: 'typescript' } });
  });

  it('moves a tab left and right by moving its neighbour, deletes it, and the last one with its block', () => {
    create(tabs(tab('Một'), tab('Hai', p('Trong hai')), tab('Ba')), p('Sau'));
    editor.commands.setTextSelection(at('Trong hai', 2));
    expect(tabState(editor.state)).toEqual({ canMoveLeft: true, canMoveRight: true, codeGroup: false });

    run(moveTab(-1));
    expect(outline()[0]).toBe('Hai | Trong hai ‖ Một |  ‖ Ba | ');
    expect(caret()).toBe('paragraph: Trong hai@2');
    expect(run(moveTab(-1))).toBe(false);
    editor.commands.undo();
    expect(outline()[0]).toBe('Một |  ‖ Hai | Trong hai ‖ Ba | ');

    run(deleteTab);
    expect(outline()[0]).toBe('Một |  ‖ Ba | ');
    expect(caret()).toBe('tabTitle: Ba@0');
    expect(shown()).toEqual(['Ba']);
    run(deleteTab);
    run(deleteTab);
    expect(outline()).toEqual(['paragraph: ', 'paragraph: Sau']);
  });

  describe('Enter', () => {
    it('in a title goes to the panel’s empty first line, or opens one, or takes the rest of the title down', () => {
      create(tabs(tab('Một'), tab('Hai', p('Trong hai')), tab('Ba bốn', p('Trong ba'))), p('Sau'));
      editor.commands.setTextSelection(at('Một', 3));
      press('Enter');
      expect(caret()).toBe('paragraph: @0');

      editor.commands.setTextSelection(at('Hai', 3));
      press('Enter');
      expect(outline()[0]).toContain('Hai |  / Trong hai');

      editor.commands.setTextSelection(at('Ba bốn', 3));
      press('Enter');
      expect(outline()[0]).toContain('Ba  | bốn / Trong ba');
      expect(caret()).toBe('paragraph: bốn@0');
    });

    it('in a code group’s title, a file name, goes to the code and leaves the name whole', () => {
      create(tabs(tab('index.ts', code('a;')), tab('b.ts', code('b;'))), p('Sau'));
      editor.commands.setTextSelection(at('index.ts', 3));
      press('Enter');

      expect(outline()[0]).toBe('index.ts | code:a; ‖ b.ts | code:b;');
      expect(caret()).toBe('codeBlock: a;@0');
    });

    it('on an empty last line of a panel leaves the block for a line after it', () => {
      create(tabs(tab('Một', p('Trong một'), p())), p('Sau'));
      editor.commands.setTextSelection(at('', 0));
      press('Enter');

      expect(outline()).toEqual(['Một | Trong một', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('in a code group’s code makes a line, and on two empty last lines leaves the group, never a line in the panel', () => {
      create(tabs(tab('a.ts', code('a;')), tab('b.ts', code('b;'))), p('Sau'));
      editor.commands.setTextSelection(at('a;', 2));
      press('Enter');
      press('Enter');
      expect(outline()[0]).toBe('a.ts | code:a;\n\n ‖ b.ts | code:b;');

      press('Enter');
      expect(outline()).toEqual(['a.ts | code:a; ‖ b.ts | code:b;', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });
  });

  it('goes on past a code group with ArrowDown at the end of its code, never making a line in the panel', () => {
    create(tabs(tab('a.ts', code('a;'))), p('Sau'));
    editor.commands.setTextSelection(at('a;', 2));
    press('ArrowDown');

    expect(outline()).toEqual(['a.ts | code:a;', 'paragraph: Sau']);
    expect(caret()).toBe('paragraph: Sau@0');
  });

  describe('Mod-Enter', () => {
    it('leaves the block from anywhere in it, a code group’s code included', () => {
      create(tabs(tab('Một', p('Trong một'))), p('Sau'));
      editor.commands.setTextSelection(at('Trong một', 2));
      press('Enter', { ctrlKey: true });
      expect(outline()).toEqual(['Một | Trong một', 'paragraph: ', 'paragraph: Sau']);
      editor.destroy();

      create(tabs(tab('a.ts', code('a;'))), p('Sau'));
      editor.commands.setTextSelection(at('a;', 1));
      press('Enter', { ctrlKey: true });
      expect(outline()).toEqual(['a.ts | code:a;', 'paragraph: ', 'paragraph: Sau']);
      expect(caret()).toBe('paragraph: @0');
    });

    it('leaves plain tabs’ code to its own Mod-Enter: a line after the code, in the panel', () => {
      create(tabs(tab('Một', p('Trong một'), code('a;'))), p('Sau'));
      editor.commands.setTextSelection(at('a;', 1));
      press('Enter', { ctrlKey: true });

      expect(outline()[0]).toBe('Một | Trong một / code:a; / ');
      expect(tabAt(editor.state)?.index).toBe(0);
    });
  });
});
