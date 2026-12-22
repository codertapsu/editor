// What runs a to-do action (editor/todo-actions.ts) is a chunk of its own,
// which starts loading as the action buttons first show in a to-do
// (use-todo-actions.ts), so that a tap can run the action at once, inside
// it. Here it fails to load, as it would offline, and then comes slowly:
// a tap before it is in runs nothing and says so, one that fails says so
// too, and the next asks for it again, in one request for the page. Its own
// Vietnamese comes with it.
import type { Editor, JSONContent } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { TodoAction } from './models/todo-action.model.js';
import type { TodoChip } from './models/todo-chip.model.js';
import type { TodoLine } from './models/todo-line.model.js';
import { mountEditor } from './mount-editor.js';
import { loadTodoCode } from './use-todo-actions.js';

/** How the chunk loads: the loads that fail next, one held until the spec lets it go, and how many were asked for. */
const chunk = vi.hoisted(() => ({ failures: 0, held: null as Promise<void> | null, asked: 0 }));

vi.mock('./editor/todo-actions.js', async (importOriginal) => {
  chunk.asked += 1;
  if (chunk.failures > 0) {
    chunk.failures -= 1;
    throw new Error('offline');
  }
  await chunk.held;

  return importOriginal();
});

/** Waits on real timers: React schedules its commits, and the chunk loads. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Time enough for a load the spec did not wait for to have begun, or a notice to have been drawn. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

const DOC: JSONContent = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
    {
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked: false },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call about the contract' }] }],
        },
      ],
    },
  ],
};
const PREPARING = 'Getting ready… Try again in a moment.';
const UNAVAILABLE = "Couldn't load this action. Check your connection and try again.";

describe("a to-do action's chunk, loaded as its buttons first show", () => {
  const editors: { element: HTMLElement; mounted: MountedEditor }[] = [];
  /** The event each run ran in. */
  const ranIn: (string | undefined)[] = [];
  const run = vi.fn<(todo: TodoLine) => Promise<TodoChip | void>>(() => {
    ranIn.push(window.event?.type);

    return new Promise(() => undefined);
  });
  const action: TodoAction = { id: 'create-task', label: 'Create task', run };

  const mount = async (host: EditorHost = { todoActions: [action] }) => {
    const element = document.body.appendChild(document.createElement('div'));
    const mounted = mountEditor(element, { defaultValue: DOC, profile: 'note', host });
    editors.push({ element, mounted });
    const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
    await until(() => Boolean(mounted.handle) && surface()?.editor !== undefined);
    const editor = surface()?.editor as Editor;
    const label = host.todoActions?.[0]?.label;
    const button = () => element.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);

    return {
      button,
      notice: () => element.querySelector('.zre__notice')?.textContent,
      /** The caret at the end of the to-do's line, where its button shows. */
      intoTodo: async () => {
        let end = -1;
        editor.state.doc.descendants((node, pos) => {
          if (node.isText && node.text?.startsWith('Call')) {
            end = pos + node.nodeSize;
          }
        });
        editor.commands.setTextSelection(end);
        await until(() => button() !== null);
      },
      /** The caret in the line before the to-do, where none shows. */
      outOfTodo: async () => {
        editor.commands.setTextSelection(1);
        await until(() => button() === null);
      },
    };
  };

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterAll(() => {
    for (const { element, mounted } of editors.splice(0)) {
      mounted.destroy();
      element.remove();
    }
  });

  // In turn, as on one page: its chunk is one, and once in it stays in.
  it('is asked for as the buttons show, and again as they show again; a tap before it is in runs nothing, and says why', async () => {
    chunk.failures = 3;
    const first = await mount();
    await settled();
    expect(chunk.asked).toBe(0);

    // Shown in a to-do, they ask for it: it fails, and nothing is said.
    await first.intoTodo();
    await until(() => chunk.asked === 1);
    await settled();
    expect(first.notice()).toBe('');
    // Shown again, they ask again.
    await first.outOfTodo();
    await first.intoTodo();
    await until(() => chunk.asked === 2);

    // A tap asks again, runs nothing, and says that it could not load.
    first.button()?.click();
    await until(() => first.notice() === UNAVAILABLE);
    expect(chunk.asked).toBe(3);

    // The next tap asks again, and says why it runs nothing while it comes;
    // one more meanwhile asks for nothing more.
    let letGo: () => void = () => undefined;
    chunk.held = new Promise((resolve) => (letGo = resolve));
    first.button()?.click();
    await until(() => chunk.asked === 4 && first.notice() === PREPARING);
    first.button()?.click();
    await settled();
    expect(chunk.asked).toBe(4);
    // One request for the page, until it fails.
    expect(loadTodoCode()).toBe(loadTodoCode());
    expect(run).not.toHaveBeenCalled();

    // In now: a tap runs the action at once, inside it, and "Getting ready…" goes.
    letGo();
    await loadTodoCode();
    expect(first.notice()).toBe(PREPARING);
    first.button()?.click();
    expect(ranIn).toEqual(['click']);
    await until(() => first.button()?.getAttribute('aria-busy') === 'true');
    await until(() => first.notice() === '');
    expect(chunk.asked).toBe(4);
  });

  it("once in, is in for every editor of the page: another's tap runs its action at once, inside it", async () => {
    const other = await mount();
    await other.intoTodo();
    await settled();
    expect(chunk.asked).toBe(4);

    other.button()?.click();
    expect(ranIn).toEqual(['click', 'click']);
    await settled();
    expect(other.notice()).toBe('');
  });

  it("brings its own Vietnamese, which an editor in Vietnamese says once it is in, beside the first load's", async () => {
    let fail: (error: Error) => void = () => undefined;
    const vietnamese = await mount({
      todoActions: [{ id: 'create-task', label: 'Tạo việc', run: () => new Promise((_, reject) => (fail = reject)) }],
      i18n: { locale: () => 'vi', subscribe: () => () => undefined },
    });
    await vietnamese.intoTodo();
    vietnamese.button()?.click();

    // At work, in the first load's words; failed, in its own, which its loader added as it came.
    await until(() => vietnamese.button()?.getAttribute('aria-description') === 'Đang thực hiện…');
    fail(new Error('503'));
    await until(() => vietnamese.notice() === 'Không thực hiện được: Tạo việc');
    expect(chunk.asked).toBe(4);
  });
});
