import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';

import type { AddButtonsOptions } from '../models/add-buttons-options.model.js';

import { AddButtons } from './add-buttons.js';
import { languageChanged } from './language.js';
import { addLastStep } from './steps.js';
import { TabsView } from './tabs.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const step = (title: string): JSONContent => ({
  type: 'step',
  content: [{ type: 'stepTitle', content: title ? [text(title)] : [] }, p()],
});
const tab = (title: string, panel: JSONContent = p()): JSONContent => ({
  type: 'tab',
  content: [{ type: 'tabTitle', content: title ? [text(title)] : [] }, panel],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const STEPS_AND_TABS = doc(
  { type: 'steps', content: [step('Một'), step('Hai')] },
  p('Giữa'),
  { type: 'tabs', content: [tab('A'), tab('B')] },
  p('Sau'),
);

/** Where the `index`-th node named `name` starts. */
function nth(editor: Editor, name: string, index: number): number {
  let found = -1;
  let left = index;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.type.name === name && left-- === 0) {
      found = pos;
    }
  });

  return found;
}

const caretIn = (editor: Editor, name: string, index: number) =>
  editor.commands.setTextSelection(nth(editor, name, index) + 1);
const stepButton = (editor: Editor) => editor.view.dom.querySelector<HTMLButtonElement>('.zre-step-add');
const tabButton = (editor: Editor) => editor.view.dom.querySelector<HTMLButtonElement>('.zre-tab-add');
/** What a screen reader names a button: its label, else its words outside what is hidden from it. */
const named = (button: Element | null) =>
  button?.getAttribute('aria-label') ??
  Array.from(button?.childNodes ?? [])
    .filter((child) => !(child instanceof Element && child.getAttribute('aria-hidden') === 'true'))
    .map((child) => child.textContent)
    .join('');
/** The titles in each block named `name` (steps, tabs), each block's joined by "|". */
const titles = (editor: Editor, name: 'steps' | 'tabs') => {
  const found: string[] = [];
  editor.state.doc.descendants((node) => {
    if (node.type.name === name) {
      found.push(Array.from({ length: node.childCount }, (_, i) => node.child(i).firstChild?.textContent).join('|'));
    }
  });

  return found;
};

describe('the buttons that add a step or a tab at the end of its block (touch)', () => {
  let editors: Editor[] = [];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => {
      editor.view.dom.parentElement?.remove();
      editor.destroy();
    });
    editors = [];
  });

  function create(content: JSONContent, options: Partial<AddButtonsOptions> = {}): Editor {
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...createSchemaExtensions(), TabsView, AddButtons.configure(options)],
      content,
    });
    editors.push(editor);

    return editor;
  }

  it('show at the end of the steps, or the tabs, holding the caret, and nowhere else', () => {
    const editor = create(STEPS_AND_TABS);

    caretIn(editor, 'stepTitle', 0);
    const add = stepButton(editor);
    expect(add?.parentElement?.matches('ol[data-type="steps"]')).toBe(true);
    expect(add?.parentElement?.lastElementChild).toBe(add);
    expect(add?.getAttribute('contenteditable')).toBe('false');
    expect(named(add)).toBe('Add step');
    expect(tabButton(editor)).toBeNull();

    editor.commands.setTextSelection(nth(editor, 'paragraph', 2) + 2);
    expect(editor.state.selection.$from.parent.textContent).toBe('Giữa');
    expect(stepButton(editor)).toBeNull();
    expect(tabButton(editor)).toBeNull();

    caretIn(editor, 'tabTitle', 1);
    const addTab = tabButton(editor);
    expect(addTab?.parentElement?.matches('div[data-type="tabs"]')).toBe(true);
    expect(addTab?.parentElement?.lastElementChild).toBe(addTab);
    expect(named(addTab)).toBe('Add tab');
    expect(stepButton(editor)).toBeNull();
  });

  it('add a step after the last, the caret in its title, the focus as it was, in one undo step', () => {
    const editor = create(STEPS_AND_TABS);
    caretIn(editor, 'stepTitle', 0);

    // The keyboard down (the editor not focused): nothing brings it up.
    stepButton(editor)?.click();
    expect(titles(editor, 'steps')).toEqual(['Một|Hai|']);
    expect(editor.state.selection.from).toBe(nth(editor, 'stepTitle', 2) + 1);
    expect(document.activeElement).not.toBe(editor.view.dom);
    // Still at the end: after the new step.
    expect(stepButton(editor)?.parentElement?.querySelectorAll(':scope > li')).toHaveLength(3);
    expect(stepButton(editor)?.parentElement?.lastElementChild).toBe(stepButton(editor));

    editor.commands.undo();
    expect(titles(editor, 'steps')).toEqual(['Một|Hai']);

    // The keyboard up: typing goes on in the new title.
    editor.view.focus();
    stepButton(editor)?.click();
    expect(editor.state.selection.from).toBe(nth(editor, 'stepTitle', 2) + 1);
    expect(document.activeElement).toBe(editor.view.dom);
  });

  it('add a tab after the last, of its kind, shown, the caret in its title', () => {
    const editor = create(STEPS_AND_TABS);
    caretIn(editor, 'tabTitle', 0);

    tabButton(editor)?.click();
    expect(titles(editor, 'tabs')).toEqual(['A|B|']);
    expect(editor.state.selection.from).toBe(nth(editor, 'tabTitle', 2) + 1);
    const shown = editor.view.dom.querySelector('.zre-tab--active [data-type="tab-title"]');
    expect(shown?.getAttribute('data-tab-name')).toBe('Tab 3');

    // In a code group, a code block in the last tab's language.
    const group = create(
      doc(
        {
          type: 'tabs',
          content: [
            tab('a.ts', { type: 'codeBlock', attrs: { language: 'typescript' } }),
            tab('b.py', { type: 'codeBlock', attrs: { language: 'python' } }),
          ],
        },
        p('Sau'),
      ),
    );
    caretIn(group, 'tabTitle', 0);
    tabButton(group)?.click();
    expect(group.state.doc.firstChild?.lastChild?.child(1).type.name).toBe('codeBlock');
    expect(group.state.doc.firstChild?.lastChild?.child(1).attrs['language']).toBe('python');
  });

  it('keep the focus where it is on a press: no caret moved, no keyboard', () => {
    const editor = create(STEPS_AND_TABS);
    caretIn(editor, 'stepTitle', 1);
    const before = editor.state.selection.from;

    for (const type of ['pointerdown', 'mousedown']) {
      const press = new Event(type, { bubbles: true, cancelable: true });
      stepButton(editor)?.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    }
    expect(editor.state.selection.from).toBe(before);
  });

  it('do nothing in an editor that cannot be edited now', () => {
    const editor = create(STEPS_AND_TABS);
    caretIn(editor, 'stepTitle', 0);
    editor.setEditable(false);

    stepButton(editor)?.click();
    expect(titles(editor, 'steps')).toEqual(['Một|Hai']);
  });

  it('show none where the block may not be added to now', () => {
    const editor = create(STEPS_AND_TABS, { offer: () => ({ steps: false, tabs: true }) });

    caretIn(editor, 'stepTitle', 0);
    expect(stepButton(editor)).toBeNull();
    caretIn(editor, 'tabTitle', 0);
    expect(tabButton(editor)).not.toBeNull();
  });

  it("say their words in the editor's language, at once on a change", () => {
    let words = { step: 'Add step', tab: 'Add tab' };
    const editor = create(STEPS_AND_TABS, { words: () => words });
    caretIn(editor, 'stepTitle', 0);
    expect(named(stepButton(editor))).toBe('Add step');

    words = { step: 'Thêm bước', tab: 'Thêm thẻ' };
    languageChanged(editor.view);
    expect(named(stepButton(editor))).toBe('Thêm bước');
    caretIn(editor, 'tabTitle', 0);
    expect(named(tabButton(editor))).toBe('Thêm thẻ');
  });

  describe('in a live note', () => {
    /** Two people on one note: two Y.Docs joined as the server joins its clients, each with an editor. */
    function twoPeople(content: JSONContent): { a: Editor; b: Editor } {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      const relay = {};
      for (const [from, to] of [
        [docA, docB],
        [docB, docA],
      ] as const) {
        from.on('update', (update: Uint8Array, origin: unknown) => {
          if (origin !== relay) {
            Y.applyUpdate(to, update, relay);
          }
        });
      }
      seedYDoc(docA, content);
      const editorOn = (ydoc: Y.Doc) => {
        const editor = new Editor({
          element: document.body.appendChild(document.createElement('div')),
          // As a live note's editors are built: Yjs owns undo.
          extensions: [
            ...createSchemaExtensions({ undoRedo: false }),
            TabsView,
            AddButtons,
            Collaboration.configure({ document: ydoc, field: 'zdoc' }),
          ],
        });
        editors.push(editor);

        return editor;
      };

      return { a: editorOn(docA), b: editorOn(docB) };
    }

    it('add after a step or a tab a collaborator added meanwhile, for both', () => {
      const { a, b } = twoPeople(STEPS_AND_TABS);
      caretIn(a, 'stepTitle', 0);
      expect(stepButton(a)).not.toBeNull();

      // While A's button shows, B adds a step at the end and names it, and
      // a line above the steps: the button's block moves.
      b.commands.command(({ state, dispatch }) => addLastStep(nth(b, 'steps', 0))(state, dispatch));
      b.commands.insertContent('Ba');
      b.commands.insertContentAt(0, p('Trước'));
      expect(titles(a, 'steps')).toEqual(['Một|Hai|Ba']);
      expect(a.state.doc.firstChild?.textContent).toBe('Trước');

      stepButton(a)?.click();
      expect(titles(a, 'steps')).toEqual(['Một|Hai|Ba|']);
      expect(titles(b, 'steps')).toEqual(['Một|Hai|Ba|']);
      expect(a.state.selection.from).toBe(nth(a, 'stepTitle', 3) + 1);

      // The same for a tab.
      caretIn(a, 'tabTitle', 0);
      caretIn(b, 'tabTitle', 1);
      b.commands.command(({ state, dispatch }) => {
        const tabsPos = nth(b, 'tabs', 0);
        const end = tabsPos + (state.doc.nodeAt(tabsPos)?.nodeSize ?? 0) - 1;
        dispatch?.(state.tr.insert(end, state.schema.nodeFromJSON(tab('C'))));

        return true;
      });
      expect(titles(a, 'tabs')).toEqual(['A|B|C']);

      tabButton(a)?.click();
      expect(titles(a, 'tabs')).toEqual(['A|B|C|']);
      expect(titles(b, 'tabs')).toEqual(['A|B|C|']);
      expect(a.state.selection.from).toBe(nth(a, 'tabTitle', 3) + 1);
    });

    it('go with their block when a collaborator deletes it, and never add elsewhere', () => {
      const { a, b } = twoPeople(STEPS_AND_TABS);
      caretIn(a, 'stepTitle', 1);
      const add = stepButton(a);
      expect(add).not.toBeNull();

      const stepsPos = nth(b, 'steps', 0);
      b.commands.deleteRange({ from: stepsPos, to: stepsPos + (b.state.doc.nodeAt(stepsPos)?.nodeSize ?? 0) });
      expect(titles(a, 'steps')).toEqual([]);
      expect(stepButton(a)).toBeNull();

      // A press that was on its way lands on nothing.
      add?.click();
      expect(titles(a, 'steps')).toEqual([]);
      expect(titles(b, 'steps')).toEqual([]);
      expect(a.state.doc.textContent).toBe(b.state.doc.textContent);
    });
  });
});
