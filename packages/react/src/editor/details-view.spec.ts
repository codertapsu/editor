import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { NodeSelection, type Transaction } from '@tiptap/pm/state';

import { withDetailsToggle } from './details-view.js';
import { IntoBlockKeys } from './into-block.js';
import { languageChanged } from './language.js';
import { placeholders } from './placeholders.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (value = ''): JSONContent => ({ type: 'paragraph', content: value ? [text(value)] : [] });
const section = (open: boolean, title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: title ? [text(title)] : [] },
    { type: 'detailsContent', content: body.length > 0 ? body : [p()] },
  ],
});
const VI = { show: 'Hiện nội dung', hide: 'Ẩn nội dung' };

describe("a collapsible section's toggle", () => {
  let editor: Editor;
  let words = VI;
  let changes: Transaction[];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
    words = VI;
  });

  /** The note editor's section, its Backspace rule and its placeholders. */
  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({ extend: { details: (details) => withDetailsToggle(details, () => words) } }),
        IntoBlockKeys,
        placeholders(() => ({ stepTitle: 'Tiêu đề bước', detailsTitle: 'Tiêu đề mục', empty: 'Viết' })),
      ],
      content: { type: 'doc', content },
    });
    changes = [];
    editor.on('transaction', ({ transaction }) => {
      if (transaction.docChanged) {
        changes.push(transaction);
      }
    });
  };
  const sectionAt = (nth: number): HTMLElement => {
    const found = editor.view.dom.querySelectorAll<HTMLElement>('[data-type="details"]')[nth];
    if (!found) {
      throw new Error(`no section ${nth}`);
    }
    return found;
  };
  const toggle = (nth = 0): HTMLButtonElement => {
    const found = sectionAt(nth).querySelector<HTMLButtonElement>(':scope > button');
    if (!found) {
      throw new Error(`no toggle in section ${nth}`);
    }
    return found;
  };
  const contentHidden = (nth = 0): boolean | 'until-found' | undefined =>
    sectionAt(nth).querySelector<HTMLElement>('[data-type="detailsContent"]')?.hidden;
  /** Each section's stored state. */
  const opened = (): boolean[] => {
    const found: boolean[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'details') {
        found.push(node.attrs['open'] === true);
      }
      return true;
    });
    return found;
  };
  const press = (target: HTMLElement, type: string) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  const key = (target: HTMLElement, type: string, init: KeyboardEventInit) => {
    const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  /** The position `offset` characters into the textblock reading `value`. */
  const at = (value: string, offset = 0): number => {
    let found = -1;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent === value) {
        found = pos + 1 + offset;
      }
      return found < 0;
    });
    return found;
  };
  /** The caret's textblock and offset. */
  const caret = (): string => {
    const { $from } = editor.state.selection;
    return `${$from.parent.type.name}: ${$from.parent.textContent}@${$from.parentOffset}`;
  };

  it('says whether the section is open and what pressing it does, an empty island in the text', () => {
    create(section(false, 'Hỏi', p('Đáp')), section(true, 'Mở', p('Bên trong')), p('Sau'));

    expect(toggle(0).className).toBe('zre-details__toggle');
    expect(toggle(0).type).toBe('button');
    expect(toggle(0).getAttribute('contenteditable')).toBe('false');
    expect(toggle(0).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(0).getAttribute('aria-label')).toBe('Hiện nội dung');
    // No words of its own: its ▸ is the stylesheet's.
    expect(toggle(0).childNodes).toHaveLength(0);
    // In the tab order, the keyboard's way to it on a computer.
    expect(toggle(0).tabIndex).toBe(0);
    expect(toggle(1).getAttribute('aria-expanded')).toBe('true');
    expect(toggle(1).getAttribute('aria-label')).toBe('Ẩn nội dung');
    // Still editor-core's section, its state stored.
    expect(editor.extensionManager.extensions.find(({ name }) => name === 'details')?.options.persist).toBe(true);
  });

  it('draws an open section open at once, as the note loads and as a section is added: never shut for a tick', () => {
    create(section(true, 'Mở', p('Bên trong')), section(false, 'Đóng', p('Ẩn')), p('Sau'));

    // No timer has run: what is drawn now is what the next frame paints.
    expect(sectionAt(0).classList.contains('is-open')).toBe(true);
    expect(contentHidden(0)).toBe(false);
    expect(sectionAt(1).classList.contains('is-open')).toBe(false);
    expect(contentHidden(1)).toBe(true);

    // One added later: from the "+" sheet, a collaborator, an undo.
    editor.commands.insertContentAt(editor.state.doc.content.size, section(true, 'Mới', p('Nội dung')));
    expect(sectionAt(2).classList.contains('is-open')).toBe(true);
    expect(contentHidden(2)).toBe(false);
    expect(toggle(2).getAttribute('aria-expanded')).toBe('true');
  });

  it("opens and closes the section with one change to its stored state, Tiptap's own click left out", () => {
    create(section(false, 'Hỏi', p('Đáp')), p('Sau'));

    press(toggle(), 'click');
    expect(opened()).toEqual([true]);
    expect(changes).toHaveLength(1);
    expect(contentHidden()).toBe(false);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Ẩn nội dung');

    press(toggle(), 'click');
    expect(opened()).toEqual([false]);
    expect(changes).toHaveLength(2);
    expect(contentHidden()).toBe(true);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('takes a caret out of the content it hides to the end of the title, and leaves any other where it is, unscrolled', () => {
    create(section(true, 'Hỏi', p('Đáp')), p('Sau'));
    editor.commands.setTextSelection(at('Đáp', 1));

    press(toggle(), 'click');
    expect(opened()).toEqual([false]);
    expect(caret()).toBe('detailsSummary: Hỏi@3');
    expect(changes.at(-1)?.scrolledIntoView).toBe(true);

    // Opening it: the caret in the title stays, and nothing scrolls to it.
    press(toggle(), 'click');
    expect(opened()).toEqual([true]);
    expect(caret()).toBe('detailsSummary: Hỏi@3');
    expect(changes.at(-1)?.scrolledIntoView).toBe(false);

    // A caret outside the section, perhaps far off: where it was, no scroll.
    editor.commands.setTextSelection(at('Sau', 2));
    press(toggle(), 'click');
    expect(opened()).toEqual([false]);
    expect(caret()).toBe('paragraph: Sau@2');
    expect(changes.at(-1)?.scrolledIntoView).toBe(false);
  });

  it('never focuses the editor, and a press on it moves neither focus nor caret', () => {
    create(section(false, 'Hỏi', p('Đáp')), p('Sau'));
    editor.commands.setTextSelection(at('Sau', 1));
    const focus = vi.spyOn(editor.view.dom, 'focus');

    expect(press(toggle(), 'pointerdown').defaultPrevented).toBe(true);
    expect(press(toggle(), 'mousedown').defaultPrevented).toBe(true);
    press(toggle(), 'click');
    vi.runOnlyPendingTimers();

    expect(opened()).toEqual([true]);
    expect(focus).not.toHaveBeenCalled();
    expect(editor.isFocused).toBe(false);
    expect(caret()).toBe('paragraph: Sau@1');
  });

  it("opens and closes once on Enter or Space, which never reach the editor's keys", () => {
    create(section(false, 'Hỏi', p('Đáp')), { type: 'horizontalRule' }, p('Sau'));
    editor.commands.setTextSelection(at('Sau', 3));
    toggle().focus();

    // Enter: its keydown left to the browser, which presses the button.
    expect(key(toggle(), 'keydown', { key: 'Enter', code: 'Enter', keyCode: 13 }).defaultPrevented).toBe(false);
    press(toggle(), 'click');
    expect(opened()).toEqual([true]);
    // No line split where the caret was.
    expect(editor.state.doc.childCount).toBe(3);
    expect(caret()).toBe('paragraph: Sau@3');

    // Space, with a block selected whole: no space in its place.
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at('Sau') - 2)));
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    key(toggle(), 'keydown', { key: ' ', code: 'Space', keyCode: 32 });
    key(toggle(), 'keypress', { key: ' ', code: 'Space', charCode: 32, keyCode: 32 });
    key(toggle(), 'keyup', { key: ' ', code: 'Space', keyCode: 32 });
    press(toggle(), 'click');

    expect(opened()).toEqual([false]);
    expect(changes).toHaveLength(2);
    expect(editor.state.doc.child(1).type.name).toBe('horizontalRule');
  });

  it('opens and closes the section on this screen only in an editor that may not be edited now', () => {
    create(section(false, 'Hỏi', p('Đáp')), p('Sau'));
    editor.setEditable(false);

    press(toggle(), 'click');

    expect(changes).toHaveLength(0);
    expect(opened()).toEqual([false]);
    expect(sectionAt(0).classList.contains('is-open')).toBe(true);
    expect(contentHidden()).toBe(false);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it("follows the stored state wherever it changes: a collaborator's change, an undo", () => {
    create(section(false, 'Hỏi', p('Đáp')), p('Sau'));

    editor.view.dispatch(editor.state.tr.setNodeMarkup(0, undefined, { open: true }));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Ẩn nội dung');
    expect(contentHidden()).toBe(false);

    editor.commands.undo();
    expect(opened()).toEqual([false]);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(contentHidden()).toBe(true);
  });

  it('says its name in a new language at once', () => {
    create(section(false, 'Hỏi', p('Đáp')), section(true, 'Mở', p('Bên trong')), p('Sau'));
    words = { show: 'Show content', hide: 'Hide content' };

    languageChanged(editor.view);

    expect(toggle(0).getAttribute('aria-label')).toBe('Show content');
    expect(toggle(1).getAttribute('aria-label')).toBe('Hide content');
  });

  it('closes a section for Backspace after it as well: the caret goes to the end of its title', () => {
    create(section(true, 'Hỏi', p('Đáp')), p('Sau'));
    press(toggle(), 'click');
    editor.commands.setTextSelection(at('Sau'));

    expect(key(editor.view.dom, 'keydown', { key: 'Backspace' }).defaultPrevented).toBe(true);
    expect(caret()).toBe('detailsSummary: Hỏi@3');
    expect(opened()).toEqual([false]);
  });

  it('shows what goes in an empty title while the caret is in it', () => {
    create(section(true, '', p('Đáp')), p('Sau'));
    const summary = () => sectionAt(0).querySelector('summary');

    editor.commands.setTextSelection(2);
    expect(summary()?.classList.contains('is-empty')).toBe(true);
    expect(summary()?.getAttribute('data-placeholder')).toBe('Tiêu đề mục');

    editor.commands.setTextSelection(at('Sau', 1));
    expect(summary()?.hasAttribute('data-placeholder')).toBe(false);
  });
});
