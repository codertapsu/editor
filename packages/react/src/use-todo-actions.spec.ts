import { docTodos } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import type { Mock } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateVector, XmlElement, type XmlFragment, XmlText } from 'yjs';

import { deleteBlock } from './editor/blocks.js';
import { collaborationExtensions } from './editor/collaboration.js';
import { deleting } from './editor/deleted.js';
import { PROFILE_TOOLS } from './editor/profile-tools.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import type { TodoAction } from './models/todo-action.model.js';
import type { TodoChip } from './models/todo-chip.model.js';
import type { TodoLine } from './models/todo-line.model.js';
import { mountEditor } from './mount-editor.js';
import { loadTodoCode } from './use-todo-actions.js';

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Time enough for whatever an action's end set off to have run its course: the chunk, the chip, the notice. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

/** A promise the spec settles when it says. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });

  return { promise, resolve, reject };
}

const t = (text: string): JSONContent => ({ type: 'text', text });
const chip = (kind: string | null, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const item = (checked: boolean, line: JSONContent[], ...more: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content: [p(...line), ...more],
});
const todos = (...items: JSONContent[]): JSONContent => ({ type: 'taskList', content: items });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

/** A person, a day and a task on the first to-do's line; a step nested under it, and a ticked to-do after. */
const LINE = [
  t('Call '),
  chip('user', 'mai', 'Mai Võ'),
  t(' about the contract before '),
  chip('date', '2026-12-25', 'Thứ 6, 25/12/2026'),
  t(' for '),
  chip('task', '104', 'Renew the office lease'),
];
const DOC = doc(
  p(t('Before')),
  todos(item(false, LINE, todos(item(true, [t('Bring the signed copy')]))), item(true, [t('Water the plants')])),
  p(t('After')),
);
const LINE_TEXT = 'Call @Mai Võ about the contract before Thứ 6, 25/12/2026 for Renew the office lease';
const LABEL = 'Create task';
/** The task an action made of the first to-do, and its chip as the document stores it. */
const MADE: TodoChip = { kind: 'task', id: '901', label: 'Call Mai Võ about the contract' };
const MADE_CHIP = chip('task', '901', 'Call Mai Võ about the contract');
const NOT_ADDED = "Done: Create task, but its link couldn't be added to the to-do.";

describe("the host's to-do actions", () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let run: Mock<(todo: TodoLine) => Promise<TodoChip | void>>;
  let action: TodoAction;

  const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
  const editor = (): Editor => {
    const found = surface()?.editor;
    if (!found) {
      throw new Error('no editor');
    }

    return found;
  };
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  // On a phone the dock rides on the keyboard, out of the editor's element.
  const dockButton = (label = LABEL) =>
    document.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);
  const toolbar = (): HTMLElement | null => document.querySelector('[role="toolbar"][aria-label="Format selection"]');
  const toolbarButton = (label = LABEL) => toolbar()?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const busy = (button: HTMLButtonElement | null | undefined) => button?.getAttribute('aria-busy') === 'true';
  /** Where the text of the textblock that starts with `words` starts. */
  const at = (words: string): number => {
    let found = -1;
    editor().state.doc.descendants((node, pos) => {
      if (found < 0 && node.isTextblock && node.textContent.startsWith(words)) {
        found = pos + 1;
      }

      return found < 0;
    });
    if (found < 0) {
      throw new Error(`no line starts with ${words}`);
    }

    return found;
  };
  /** Where the textblock that starts with `words` ends. */
  const endOf = (words: string): number => {
    const from = at(words);

    return from + (editor().state.doc.resolve(from).parent.content.size ?? 0);
  };
  /** The caret at the start or the end of the line that starts with `words`, the dock drawn for it. */
  const caretIn = async (words: string, where: 'start' | 'end' = 'end') => {
    editor().commands.setTextSelection(where === 'end' ? endOf(words) : at(words));
    await settled();
  };

  const mount = async (props: Partial<RichEditorProps> = {}, actions: readonly TodoAction[] = [action]) => {
    mounted = mountEditor(element, { defaultValue: DOC, profile: 'note', host: { todoActions: actions }, ...props });
    await until(() => Boolean(mounted?.handle) && surface() !== null);
  };

  beforeAll(async () => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    // What runs an action in, with its own Vietnamese, as it is by a tap once the buttons have shown
    // (todo-actions-loading.spec.ts).
    await loadTodoCode();
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    run = vi.fn<(todo: TodoLine) => Promise<TodoChip | void>>(() => new Promise(() => undefined));
    action = { id: 'create-task', label: LABEL, icon: 'check_circle', run };
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('offered', () => {
    it('is a tool of every surface', () => {
      const offered = Object.fromEntries(
        Object.entries(PROFILE_TOOLS).map(([profile, tools]) => [profile, tools.todoActions]),
      );

      expect(offered).toEqual({ comment: true, description: true, note: true });
    });

    it("in the dock's text row while the caret is in a to-do, a button each with its label, right after Italic", async () => {
      // An icon name of no icon of the editor's, though every object has it.
      const remind: TodoAction = {
        id: 'remind',
        label: 'Remind me',
        icon: 'constructor',
        run: vi.fn(() => Promise.resolve()),
      };
      await mount({}, [action, remind]);
      await caretIn('Before');
      expect(dockButton()).toBeNull();

      await caretIn('Call');
      const row = Array.from(document.querySelectorAll<HTMLButtonElement>('.zre-dock button')).map(
        (button) => button.getAttribute('aria-label') ?? '',
      );
      // Bold and Italic first, which stay on a 360px screen: the actions, labelled, would push them off.
      expect(row.slice(row.indexOf('To-do list'), row.indexOf('To-do list') + 6)).toEqual([
        'To-do list',
        'Bold',
        'Italic',
        LABEL,
        'Remind me',
        'Underline',
      ]);
      expect(dockButton()?.textContent).toBe(LABEL);
      // The host's icon where it is one of the editor's, else a to-do's own.
      expect(dockButton()?.querySelector('svg')?.getAttribute('data-icon')).toBe('check_circle');
      expect(dockButton('Remind me')?.querySelector('svg')?.getAttribute('data-icon')).toBe('task_alt');

      // A step nested in a to-do is one too; the text after the list is none.
      await caretIn('Bring');
      expect(dockButton()).not.toBeNull();
      await caretIn('After');
      await until(() => dockButton() === null);
    });

    it('in the dock on a phone too, on the keyboard', async () => {
      vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }));
      await mount();
      editor().commands.focus(endOf('Water'));
      await until(() => dockButton() !== null);

      expect(element.querySelector('.zre-dock--inline')).toBeNull();
      expect(toolbar()).toBeNull();
    });

    it('in the selection toolbar, last, for a selection that lies within one to-do, and not across two', async () => {
      await mount();
      editor().view.focus();
      editor().commands.setTextSelection({ from: at('Call'), to: at('Call') + 4 });
      await until(() => toolbarButton() != null);
      const buttons = Array.from(toolbar()?.querySelectorAll('button') ?? []);
      expect(buttons.at(-1)?.getAttribute('aria-label')).toBe(LABEL);
      expect(buttons.at(-1)?.previousElementSibling?.className).toBe('zre-dock__divider');

      editor().commands.setTextSelection({ from: at('Call'), to: at('Water') + 2 });
      await until(() => toolbar()?.querySelector('button[aria-label="Bold"]') != null && toolbarButton() == null);
      editor().commands.setTextSelection({ from: at('Before'), to: at('Before') + 3 });
      await until(() => toolbar()?.querySelector('button[aria-label="Bold"]') != null && toolbarButton() == null);
    });

    it.each<[string, readonly TodoAction[] | undefined]>([
      ['without any', undefined],
      ['with an empty list', []],
    ])('nowhere when the host lends %s', async (_, actions) => {
      mounted = mountEditor(element, {
        defaultValue: DOC,
        profile: 'note',
        host: actions ? { todoActions: actions } : {},
      });
      await until(() => Boolean(mounted?.handle) && surface() !== null);
      await caretIn('Call');
      editor().view.focus();
      editor().commands.setTextSelection({ from: at('Call'), to: at('Call') + 4 });
      await until(() => toolbar()?.querySelector('button[aria-label="Bold"]') != null);

      expect(document.querySelector(`button[aria-label="${LABEL}"]`)).toBeNull();
      expect(document.querySelector('.zre-dock__button[aria-busy]')).toBeNull();
    });

    it('nowhere while the editor takes no edits', async () => {
      await mount({ readOnly: true });
      editor().commands.setTextSelection(endOf('Call'));
      await settled();

      expect(document.querySelector(`button[aria-label="${LABEL}"]`)).toBeNull();
    });
  });

  describe('run', () => {
    it('inside the tap itself, before anything else happens', async () => {
      await mount();
      await caretIn('Call');
      const seen: { event: string | undefined; busy: boolean }[] = [];
      run.mockImplementation(() => {
        seen.push({ event: window.event?.type, busy: busy(dockButton()) });

        return new Promise(() => undefined);
      });

      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(1);
      expect(seen).toEqual([{ event: 'click', busy: false }]);
      await until(() => busy(dockButton()));
    });

    it("with the to-do's own line as editor-core's docTodos reads it, its chips as stored, and its tick", async () => {
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await caretIn('Water', 'start');
      dockButton()?.click();
      await caretIn('Bring');
      dockButton()?.click();

      const todosNow = docTodos(editor().getJSON());
      expect(run.mock.calls.map(([todo]) => todo.text)).toEqual([
        todosNow[0]?.text,
        todosNow[2]?.text,
        todosNow[1]?.text,
      ]);
      const mai = { kind: 'user', id: 'mai', label: 'Mai Võ' };
      const friday = { kind: 'date', id: '2026-12-25', label: 'Thứ 6, 25/12/2026' };
      const lease = { kind: 'task', id: '104', label: 'Renew the office lease' };
      expect(run.mock.calls[0]?.[0]).toEqual({
        text: LINE_TEXT,
        chips: [mai, friday, lease],
        parts: ['Call ', mai, ' about the contract before ', friday, ' for ', lease],
        checked: false,
      });
      const only = (text: string) => ({ text, chips: [], parts: [text], checked: true });
      expect(run.mock.calls[1]?.[0]).toEqual(only('Water the plants'));
      expect(run.mock.calls[2]?.[0]).toEqual(only('Bring the signed copy'));
    });

    it("says a person's chip that stores no kind as 'user', a line break as one, and marked words as one with the rest", async () => {
      mounted = mountEditor(element, {
        defaultValue: doc(
          todos(
            item(false, [
              chip(null, 'an', 'An Nguyễn'),
              t(' and'),
              { type: 'hardBreak' },
              { ...t('mo'), marks: [{ type: 'bold' }] },
              t('re '),
            ]),
          ),
        ),
        profile: 'note',
        host: { todoActions: [action] },
      });
      await until(() => Boolean(mounted?.handle) && surface() !== null);
      // Just after the chip: the list, the item and the line open before it.
      editor().commands.setTextSelection(4);
      await until(() => dockButton() !== null);
      dockButton()?.click();

      expect(run.mock.calls[0]?.[0]).toEqual({
        text: docTodos(editor().getJSON())[0]?.text,
        chips: [{ kind: 'user', id: 'an', label: 'An Nguyễn' }],
        parts: [{ kind: 'user', id: 'an', label: 'An Nguyễn' }, ' and\nmore '],
        checked: false,
      });
      expect(run.mock.calls[0]?.[0].text).toBe('@An Nguyễn and\nmore');
    });

    it('once at a time for a to-do: its button shows it is working, and a second tap starts nothing', async () => {
      const remind: TodoAction = {
        id: 'remind',
        label: 'Remind me',
        run: vi.fn(() => new Promise<void>(() => undefined)),
      };
      await mount({}, [action, remind]);
      await caretIn('Call');
      // Two taps before React draws the first: the second starts nothing.
      dockButton()?.click();
      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(1);

      await until(() => busy(dockButton()));
      expect(dockButton()?.getAttribute('aria-disabled')).toBe('true');
      expect(dockButton()?.getAttribute('title')).toBe('Working…');
      // The to-do's other actions wait too, without showing work of their own.
      expect(busy(dockButton('Remind me'))).toBe(false);
      expect(dockButton('Remind me')?.getAttribute('aria-disabled')).toBe('true');
      dockButton()?.click();
      dockButton('Remind me')?.click();
      expect(run).toHaveBeenCalledTimes(1);
      expect(remind.run).not.toHaveBeenCalled();

      // Another to-do's are its own.
      await caretIn('Water');
      await until(() => !busy(dockButton()));
      expect(dockButton()?.hasAttribute('aria-disabled')).toBe(false);
      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(2);
    });

    it('not once the editor stopped taking edits, before the buttons went', async () => {
      await mount();
      await caretIn('Call');
      const button = dockButton();
      editor().setEditable(false);
      button?.click();

      expect(run).not.toHaveBeenCalled();
    });
  });

  describe('ending', () => {
    it("in AbortError, cancelled in the host's own UI: says nothing, adds nothing, and frees the button", async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      const before = editor().getJSON();
      dockButton()?.click();
      await until(() => busy(dockButton()));

      ending.reject(new DOMException('The person closed the sheet.', 'AbortError'));
      await until(() => !busy(dockButton()));
      await settled();
      expect(notice()).toBe('');
      expect(editor().getJSON()).toEqual(before);
      expect(dockButton()?.hasAttribute('aria-disabled')).toBe(false);
    });

    it('in nothing given back, done in the host alone: says nothing, adds nothing, and frees the button', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      const before = editor().getJSON();
      dockButton()?.click();
      await until(() => busy(dockButton()));

      ending.resolve(undefined);
      await until(() => !busy(dockButton()));
      await settled();
      expect(notice()).toBe('');
      expect(editor().getJSON()).toEqual(before);
      expect(dockButton()?.hasAttribute('aria-disabled')).toBe(false);
    });

    it.each<[string, () => Promise<TodoChip | void>]>([
      ['rejects', () => Promise.reject(new Error('Upstream said: 503 for Call Mai about the contract'))],
      [
        'throws',
        () => {
          throw new TypeError('Upstream said: no such list');
        },
      ],
    ])("in any other failure (it %s): says it failed, with the action's label alone", async (_, fails) => {
      const logs = (['error', 'warn', 'log', 'info', 'debug'] as const).map((level) =>
        vi.spyOn(console, level).mockImplementation(() => undefined),
      );
      run.mockImplementation(fails);
      await mount();
      await caretIn('Call');
      const before = editor().getJSON();
      dockButton()?.click();

      await until(() => notice() === "Couldn't: Create task");
      expect(editor().getJSON()).toEqual(before);
      await until(() => !busy(dockButton()));
      // Nothing of the to-do, or of the error, written anywhere.
      expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toMatch(/contract|Upstream/);
    });

    it('in a failure whose notice the next tap takes away, as it runs the action again, which adds its chip', async () => {
      run.mockImplementationOnce(() => Promise.reject(new Error('503'))).mockResolvedValueOnce(MADE);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await until(() => notice() === "Couldn't: Create task");
      await until(() => !busy(dockButton()));

      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(2);
      await until(() => element.querySelector('[data-type="mention"][data-mention-id="901"]') !== null);
      expect(notice()).toBe('');
    });

    // The notice does not say which to-do failed: beside another's action, it would read as that one's.
    it("in a failure whose notice the next tap takes away, another to-do's too", async () => {
      run.mockImplementationOnce(() => Promise.reject(new Error('503')));
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await until(() => notice() === "Couldn't: Create task");

      await caretIn('Water');
      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(2);
      await until(() => busy(dockButton()));
      expect(notice()).toBe('');
    });

    it('in a failure whose notice another took the place of, which the next tap leaves: a block deleted, say', async () => {
      run.mockImplementationOnce(() => Promise.reject(new Error('503')));
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await until(() => notice() === "Couldn't: Create task");
      await until(() => !busy(dockButton()));
      await caretIn('After');
      editor()
        .chain()
        .command(({ state, dispatch }) => deleting('block', deleteBlock)(state, dispatch))
        .run();
      await until(() => notice() === 'Block deleted.');

      await caretIn('Call');
      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(2);
      await until(() => busy(dockButton()));
      expect(notice()).toBe('Block deleted.');
    });

    it('in Vietnamese where the editor speaks it', async () => {
      run.mockImplementation(() => Promise.reject(new Error('503')));
      await mount({
        host: {
          todoActions: [{ ...action, label: 'Tạo việc' }],
          i18n: { locale: () => 'vi', subscribe: () => () => undefined },
        },
      });
      await caretIn('Call');
      await until(() => dockButton('Tạo việc') !== null);
      dockButton('Tạo việc')?.click();

      await until(() => notice() === 'Không thực hiện được: Tạo việc');
    });
  });

  describe('giving back a chip', () => {
    /** What the line that starts with `words` holds. */
    const lineOf = (words: string) => editor().state.doc.resolve(at(words)).parent.toJSON().content as JSONContent[];
    const has = (id: string) => element.querySelector(`[data-type="mention"][data-mention-id="${id}"]`) !== null;
    const undo = () => dockButton('Undo')?.click();
    /** Just before the to-do item whose line starts with `words`. */
    const itemOf = (words: string) => {
      const $line = editor().state.doc.resolve(at(words));

      return $line.before($line.depth - 1);
    };

    it("adds it at the end of the to-do's own line, after a space, drawn as any chip of its kind; the caret stays", async () => {
      run.mockResolvedValue(MADE);
      await mount();
      await caretIn('Call');
      const caret = editor().state.selection.from;
      dockButton()?.click();
      await until(() => has('901'));

      expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
      // What is nested under it, and the to-do after, as they were.
      expect(lineOf('Bring')).toEqual([t('Bring the signed copy')]);
      expect(lineOf('Water')).toEqual([t('Water the plants')]);
      expect(element.querySelector('[data-mention-id="901"]')?.className).toContain('zre-chip--task');
      expect(editor().state.selection.from).toBe(caret);
      await until(() => !busy(dockButton()));
      expect(notice()).toBe('');
      // What is typed next goes where the caret was, before the chip.
      editor().commands.insertContent('!');
      expect(lineOf('Call')).toEqual([...LINE, t('! '), MADE_CHIP]);
    });

    it('adds no space after one, after a line break, or on an empty line', async () => {
      mounted = mountEditor(element, {
        defaultValue: doc(
          todos(item(false, [t('Water the plants ')]), item(false, [t('Ask'), { type: 'hardBreak' }]), item(false, [])),
        ),
        profile: 'note',
        host: { todoActions: [action] },
      });
      await until(() => Boolean(mounted?.handle) && surface() !== null);
      const chipOn = async (pos: number, id: string) => {
        run.mockResolvedValueOnce({ ...MADE, id });
        editor().commands.setTextSelection(pos);
        await until(() => dockButton() !== null && !busy(dockButton()));
        dockButton()?.click();
        await until(() => has(id));
      };
      await chipOn(endOf('Water'), '1');
      await chipOn(endOf('Ask'), '2');
      let empty = -1;
      editor().state.doc.descendants((node, pos) => {
        if (node.type.name === 'taskItem' && node.textContent === '') {
          empty = pos + 2;
        }
      });
      await chipOn(empty, '3');

      expect(lineOf('Water')).toEqual([t('Water the plants '), chip('task', '1', MADE.label)]);
      expect(lineOf('Ask')).toEqual([t('Ask'), { type: 'hardBreak' }, chip('task', '2', MADE.label)]);
      expect(editor().state.doc.resolve(empty).parent.toJSON().content).toEqual([chip('task', '3', MADE.label)]);
    });

    it('as an undo step of its own, whatever was typed just before it or comes just after', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      editor().commands.insertContent(' today');
      ending.resolve(MADE);
      await until(() => has('901'));
      editor().commands.insertContent('!');
      expect(lineOf('Call')).toEqual([...LINE, t(' today! '), MADE_CHIP]);

      undo();
      expect(lineOf('Call')).toEqual([...LINE, t(' today '), MADE_CHIP]);
      undo();
      expect(lineOf('Call')).toEqual([...LINE, t(' today')]);
      undo();
      expect(lineOf('Call')).toEqual(LINE);
    });

    it('keeps the marks the caret will type with, and an address the line ends in as typed', async () => {
      run.mockResolvedValue(MADE);
      mounted = mountEditor(element, {
        defaultValue: doc(todos(item(false, [t('Read https://example.com/guide')]))),
        profile: 'note',
        host: { todoActions: [action] },
      });
      await until(() => Boolean(mounted?.handle) && surface() !== null);
      await caretIn('Read');
      editor().commands.toggleBold();
      dockButton()?.click();
      await until(() => has('901'));

      expect(lineOf('Read')).toEqual([t('Read https://example.com/guide '), MADE_CHIP]);
      expect(editor().state.storedMarks?.map((mark) => mark.type.name)).toEqual(['bold']);
    });

    it('leaves a selection over the to-do as it was', async () => {
      run.mockResolvedValue(MADE);
      await mount();
      editor().view.focus();
      editor().commands.setTextSelection({ from: at('Call'), to: endOf('Call') });
      await until(() => toolbarButton() != null);
      toolbarButton()?.click();
      await until(() => has('901'));

      expect(editor().state.selection.from).toBe(at('Call'));
      expect(editor().state.selection.to).toBe(endOf('Call') - 2);
    });

    it('finds the to-do where it went meanwhile: lines typed above it, words typed in it, ticked', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      editor().commands.insertContentAt(0, [p(t('Typed above')), p(t('And more'))], { updateSelection: false });
      editor().commands.insertContent(' today');
      editor().commands.command(({ tr }) => {
        const pos = itemOf('Call');
        tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)?.attrs, checked: true });

        return true;
      });
      ending.resolve(MADE);
      await until(() => has('901'));

      expect(lineOf('Call')).toEqual([...LINE, t(' today '), MADE_CHIP]);
      expect(editor().state.doc.nodeAt(itemOf('Call'))?.attrs['checked']).toBe(true);
    });

    it('follows the to-do down when Enter at the start of its line leaves an empty one above it', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Water', 'start');
      dockButton()?.click();
      editor().commands.splitListItem('taskItem');
      // The empty to-do left above, its line just inside it.
      const empty = itemOf('Water') - 4;
      expect(editor().state.doc.nodeAt(empty)?.type.name).toBe('taskItem');
      expect(editor().state.doc.nodeAt(empty)?.textContent).toBe('');

      // The caret went down with the line, and its buttons still show the action working.
      await until(() => busy(dockButton()));
      dockButton()?.click();
      expect(run).toHaveBeenCalledTimes(1);
      // The empty one's are free.
      editor().commands.setTextSelection(empty + 2);
      await until(() => dockButton() !== null && !busy(dockButton()));
      expect(dockButton()?.hasAttribute('aria-disabled')).toBe(false);

      ending.resolve(MADE);
      await until(() => has('901'));
      expect(lineOf('Water')).toEqual([t('Water the plants '), MADE_CHIP]);
      expect(editor().state.doc.nodeAt(empty)?.textContent).toBe('');
    });

    it.each<[string, (editor: Editor) => void]>([
      [
        'into the line above (a selection from its end deleted)',
        (e) => e.commands.deleteRange({ from: endOf('Ask'), to: at('Buy') }),
      ],
      ['as a line of its own (Backspace at the start of its line)', (e) => e.commands.joinBackward()],
    ])('adds nothing where the to-do was joined to the one above by then, %s, and says so', async (_, join) => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      mounted = mountEditor(element, {
        defaultValue: doc(todos(item(false, [t('Ask the landlord')]), item(false, [t('Buy the paint')]))),
        profile: 'note',
        host: { todoActions: [action] },
      });
      await until(() => Boolean(mounted?.handle) && surface() !== null);
      await caretIn('Buy', 'start');
      dockButton()?.click();
      join(editor());
      expect(editor().state.doc.firstChild?.childCount).toBe(1);
      const before = editor().getJSON();
      ending.resolve(MADE);

      await until(() => notice() === NOT_ADDED);
      expect(editor().getJSON()).toEqual(before);
    });

    it('adds nothing where the to-do is gone by then, and says so', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Water');
      dockButton()?.click();
      const pos = itemOf('Water');
      editor()
        .chain()
        .deleteRange({ from: pos, to: pos + (editor().state.doc.nodeAt(pos)?.nodeSize ?? 0) })
        .run();
      const before = editor().getJSON();
      ending.resolve(MADE);

      await until(() => notice() === NOT_ADDED);
      expect(editor().getJSON()).toEqual(before);
      expect(has('901')).toBe(false);
    });

    it('adds nothing where the to-do is a bullet by then, its line though the same, and says so', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Water');
      dockButton()?.click();
      editor().commands.toggleBulletList();
      expect(lineOf('Water')).toEqual([t('Water the plants')]);
      expect(editor().state.doc.resolve(at('Water')).node(-1).type.name).toBe('listItem');
      const before = editor().getJSON();
      ending.resolve(MADE);

      await until(() => notice() === NOT_ADDED);
      expect(editor().getJSON()).toEqual(before);
    });

    it('adds nothing once the editor no longer takes edits, and says so', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      mounted?.update({ readOnly: true });
      await until(() => !editor().isEditable);
      const before = editor().getJSON();
      ending.resolve(MADE);

      await until(() => notice() === NOT_ADDED);
      expect(editor().getJSON()).toEqual(before);
    });

    it.each<[string, unknown]>([
      ['no id', { kind: 'task', id: ' ', label: 'Untitled' }],
      ['no kind', { id: '901', label: 'Untitled' }],
      ['an empty kind', { kind: '', id: '901', label: 'Untitled' }],
      ['a kind of spaces alone', { kind: '  ', id: '901', label: 'Untitled' }],
      ['an id past 128 characters', { kind: 'task', id: '9'.repeat(129), label: 'Untitled' }],
      ['a kind past 32 characters', { kind: 'k'.repeat(33), id: '901', label: 'Untitled' }],
      ['no chip at all', 'task 901'],
    ])('adds nothing for a chip the editor keeps none of (%s), and says so', async (_, value) => {
      run.mockResolvedValue(value as TodoChip);
      await mount();
      await caretIn('Call');
      const before = editor().getJSON();
      dockButton()?.click();

      await until(() => notice() === NOT_ADDED);
      expect(editor().getJSON()).toEqual(before);
    });

    it("says no more that one couldn't be added once the next tap runs the action again, which adds its chip", async () => {
      run.mockResolvedValueOnce({ id: '901', label: 'Untitled' } as TodoChip).mockResolvedValueOnce(MADE);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await until(() => notice() === NOT_ADDED);
      await until(() => !busy(dockButton()));

      dockButton()?.click();
      await until(() => has('901'));
      expect(notice()).toBe('');
    });

    it("keeps a chip's label to 512 characters, and a person's chip where the action names one", async () => {
      run.mockResolvedValue({ kind: ' user ', id: ' an ', label: `${'a'.repeat(600)} ` });
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      await until(() => has('an'));

      expect(lineOf('Call').at(-1)).toEqual(chip('user', 'an', 'a'.repeat(512)));
    });

    it('waits for a word being composed to end, then adds it', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      const { dom } = editor().view;
      dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      expect(editor().view.composing).toBe(true);
      ending.resolve(MADE);
      await settled();
      expect(has('901')).toBe(false);
      expect(busy(dockButton())).toBe(true);

      dom.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
      await until(() => has('901'));
      expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
      await until(() => !busy(dockButton()));
    });

    it('waits again where the keyboard starts on the next word before the chip goes in', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      const { dom } = editor().view;
      dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      ending.resolve(MADE);
      await settled();
      // One word ends, and the next begins before the task the chip waited for.
      dom.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
      dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
      await settled();
      expect(editor().view.composing).toBe(true);
      expect(has('901')).toBe(false);
      expect(busy(dockButton())).toBe(true);

      dom.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
      await until(() => has('901'));
      expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
      await until(() => !busy(dockButton()));
    });

    it('adds nothing once the editor is gone: nothing dispatched, its document as it was', async () => {
      const ending = deferred<TodoChip | void>();
      run.mockReturnValue(ending.promise);
      await mount();
      await caretIn('Call');
      dockButton()?.click();
      const gone = editor();
      mounted?.destroy();
      mounted = null;
      // Tiptap destroys the editor a moment after its root is taken out.
      await until(() => gone.isDestroyed);
      // A stand-in then takes the view's place, a new one at each read, and
      // its dispatch still applies what it is given, through the editor's own.
      const dispatched = vi.spyOn(
        gone as unknown as { dispatchTransaction: (tr: Transaction) => void },
        'dispatchTransaction',
      );
      const before = gone.state.doc;
      ending.resolve(MADE);
      await settled();

      expect(dispatched).not.toHaveBeenCalled();
      expect(gone.state.doc).toBe(before);
    });

    describe('on a live note', () => {
      let ydoc: Doc;
      let awareness: Awareness;

      const shared = () => ydoc.getXmlFragment('zdoc').toString();
      const mountLive = () =>
        mount({
          collaboration: collaborationExtensions({
            doc: ydoc,
            field: 'zdoc',
            provider: { awareness },
            user: { id: 'an', name: 'An', color: '#0a7cff' },
          }),
        });
      /** A collaborator's change to the note, made on their copy and sent to this one. */
      const collaborator = (change: (blocks: XmlElement[], note: XmlFragment) => void) => {
        const theirs = new Doc();
        applyUpdate(theirs, encodeStateAsUpdate(ydoc));
        const note = theirs.getXmlFragment('zdoc');
        change(note.toArray() as XmlElement[], note);
        applyUpdate(ydoc, encodeStateAsUpdate(theirs, encodeStateVector(ydoc)));
        theirs.destroy();
      };

      beforeEach(() => {
        ydoc = new Doc();
        seedYDoc(ydoc, DOC);
        awareness = new Awareness(ydoc);
      });

      afterEach(() => {
        awareness.destroy();
        ydoc.destroy();
      });

      it("adds it for everyone, as an undo step of this person's own", async () => {
        const ending = deferred<TodoChip | void>();
        run.mockReturnValue(ending.promise);
        await mountLive();
        await caretIn('Call');
        dockButton()?.click();
        editor().commands.insertContent(' today');
        ending.resolve(MADE);
        await until(() => has('901'));
        editor().commands.insertContent('!');
        expect(shared()).toContain('901');

        undo();
        expect(lineOf('Call')).toEqual([...LINE, t(' today '), MADE_CHIP]);
        undo();
        expect(lineOf('Call')).toEqual([...LINE, t(' today')]);
        expect(shared()).not.toContain('901');
        undo();
        expect(lineOf('Call')).toEqual(LINE);
      });

      it("finds the to-do after a collaborator's block put in above it", async () => {
        const ending = deferred<TodoChip | void>();
        run.mockReturnValue(ending.promise);
        await mountLive();
        await caretIn('Call');
        dockButton()?.click();
        collaborator((_, note) => {
          const block = new XmlElement('paragraph');
          block.insert(0, [new XmlText('From a colleague')]);
          note.insert(0, [block]);
        });
        expect(editor().state.doc.firstChild?.textContent).toBe('From a colleague');
        ending.resolve(MADE);
        await until(() => has('901'));

        expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
        expect(shared()).toContain('901');
      });

      it("finds it after a collaborator's change to another to-do of its list", async () => {
        const ending = deferred<TodoChip | void>();
        run.mockReturnValue(ending.promise);
        await mountLive();
        await caretIn('Call');
        dockButton()?.click();
        collaborator((blocks) => {
          const list = blocks.find((block) => block.nodeName === 'taskList');
          const water = list?.get(1) as XmlElement | undefined;
          ((water?.get(0) as XmlElement | undefined)?.get(0) as XmlText | undefined)?.insert(0, 'Gently: ');
        });
        expect(lineOf('Gently')).toEqual([t('Gently: Water the plants')]);
        ending.resolve(MADE);
        await until(() => has('901'));

        expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
      });

      it('finds it after a collaborator ticked it and changed the step nested under it', async () => {
        const ending = deferred<TodoChip | void>();
        run.mockReturnValue(ending.promise);
        await mountLive();
        await caretIn('Call');
        dockButton()?.click();
        collaborator((blocks) => {
          const call = blocks.find((block) => block.nodeName === 'taskList')?.get(0) as
            XmlElement<{ checked: boolean }> | undefined;
          call?.setAttribute('checked', true);
          const bring = (call?.get(1) as XmlElement | undefined)?.get(0) as XmlElement | undefined;
          ((bring?.get(0) as XmlElement | undefined)?.get(0) as XmlText | undefined)?.insert(0, 'Today: ');
        });
        expect(lineOf('Today')).toEqual([t('Today: Bring the signed copy')]);
        expect(editor().state.doc.nodeAt(itemOf('Call'))?.attrs['checked']).toBe(true);
        // Its buttons still show the action working.
        await until(() => busy(dockButton()));
        ending.resolve(MADE);
        await until(() => has('901'));

        expect(lineOf('Call')).toEqual([...LINE, t(' '), MADE_CHIP]);
        expect(shared()).toContain('901');
      });

      it("finds it after words typed in it and its tick, between a collaborator's changes to its list", async () => {
        const ending = deferred<TodoChip | void>();
        run.mockReturnValue(ending.promise);
        await mountLive();
        await caretIn('Call');
        dockButton()?.click();
        /** The collaborator's words put at the start of the other to-do, "Water the plants". */
        const beforeWater = (words: string) =>
          collaborator((blocks) => {
            const water = blocks.find((block) => block.nodeName === 'taskList')?.get(1) as XmlElement | undefined;
            ((water?.get(0) as XmlElement | undefined)?.get(0) as XmlText | undefined)?.insert(0, words);
          });
        beforeWater('Gently: ');
        editor().commands.insertContent(' today');
        editor().commands.command(({ tr }) => {
          const pos = itemOf('Call');
          tr.setNodeMarkup(pos, undefined, { ...tr.doc.nodeAt(pos)?.attrs, checked: true });

          return true;
        });
        beforeWater('Now: ');
        expect(lineOf('Now')).toEqual([t('Now: Gently: Water the plants')]);
        expect(lineOf('Call')).toEqual([...LINE, t(' today')]);
        await until(() => busy(dockButton()));
        ending.resolve(MADE);
        await until(() => has('901'));

        expect(lineOf('Call')).toEqual([...LINE, t(' today '), MADE_CHIP]);
        expect(editor().state.doc.nodeAt(itemOf('Call'))?.attrs['checked']).toBe(true);
        expect(shared()).toContain('901');
      });
    });
  });
});
