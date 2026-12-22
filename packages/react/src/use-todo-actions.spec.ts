import { docTodos } from '@codertapsu/editor-core';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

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
    // What runs an action in, as it is by a tap once the buttons have shown (todo-actions-loading.spec.ts).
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

    it("in the dock's text row while the caret is in a to-do, a button each with its label, after the list buttons", async () => {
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
      expect(row.slice(row.indexOf('To-do list'), row.indexOf('To-do list') + 4)).toEqual([
        'To-do list',
        LABEL,
        'Remind me',
        'Bold',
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
      expect(run.mock.calls[0]?.[0]).toEqual({
        text: LINE_TEXT,
        chips: [
          { kind: 'user', id: 'mai', label: 'Mai Võ' },
          { kind: 'date', id: '2026-12-25', label: 'Thứ 6, 25/12/2026' },
          { kind: 'task', id: '104', label: 'Renew the office lease' },
        ],
        checked: false,
      });
      expect(run.mock.calls[1]?.[0]).toEqual({ text: 'Water the plants', chips: [], checked: true });
      expect(run.mock.calls[2]?.[0]).toEqual({ text: 'Bring the signed copy', chips: [], checked: true });
    });

    it("says a person's chip that stores no kind as 'user', and a line break as one", async () => {
      mounted = mountEditor(element, {
        defaultValue: doc(
          todos(item(false, [chip(null, 'an', 'An Nguyễn'), t(' and'), { type: 'hardBreak' }, t('more ')])),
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
});
