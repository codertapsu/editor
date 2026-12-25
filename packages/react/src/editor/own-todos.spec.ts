import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Awareness } from 'y-protocols/awareness';
import { applyUpdate, Doc, encodeStateAsUpdate, type XmlElement } from 'yjs';

import type { EditorNotice } from '../models/editor-notice.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';
import { editorWord } from '../rich-editor-i18n.js';

import { withChipView } from './chip-view.js';
import { collaborationExtensions } from './collaboration.js';
import { OTHERS_WAIT, TICK_WAIT } from './own-todos.js';
import { withTaskItemName } from './task-item-name.js';
import { TaskToggleWithoutFocus } from './task-toggle.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const task = (id: string, label = id): JSONContent => ({ type: 'mention', attrs: { kind: 'task', id, label } });
const line = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const todo = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const list = (...content: JSONContent[]): JSONContent => ({ type: 'taskList', content });

describe('a to-do and the task made of it', () => {
  let tasks: Record<string, ReferenceState>;
  let setDone: ReturnType<typeof vi.fn<NonNullable<ReferenceProvider['setDone']>>>;
  let resolve: ReturnType<typeof vi.fn<NonNullable<ReferenceProvider['resolve']>>>;
  let provider: ReferenceProvider;
  let notices: (EditorNotice | null)[];
  let opened: unknown[];
  const editors: Editor[] = [];

  const build = (content: JSONContent[] | null, extra: ConstructorParameters<typeof Editor>[0] = {}) => {
    const { extensions = [], ...options } = extra ?? {};
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [
        ...createSchemaExtensions({
          undoRedo: extensions.length === 0,
          extend: {
            mention: (mention) =>
              withChipView(mention, {
                provider: (kind) => (kind === 'task' ? provider : undefined),
                locale: () => 'en',
                words: () => ({ noAccess: 'No access', done: 'done', closed: 'closed', overdue: 'Overdue' }),
                pressed: () => undefined,
                open: (reference) => opened.push(reference),
                canOpen: () => true,
                own: { translate: () => (_key, english) => english, notify: (notice) => notices.push(notice) },
              }),
            taskItem: (item) => withTaskItemName(item, () => 'Empty to-do'),
          },
        }),
        TaskToggleWithoutFocus,
        ...extensions,
      ],
      ...(content ? { content: { type: 'doc', content } } : {}),
      ...options,
    });
    editors.push(editor);

    return editor;
  };
  /** Lets what is asked go out and come back, and what loads load. */
  const settle = async (ms = 0) => {
    for (let round = 0; round < 3; round += 1) {
      await vi.dynamicImportSettled();
      await vi.advanceTimersByTimeAsync(round === 0 ? ms : 0);
    }
  };
  const open = async (...content: JSONContent[]) => {
    const editor = build(content);
    await settle();

    return editor;
  };
  const boxes = (editor: Editor) => Array.from(editor.view.dom.querySelectorAll<HTMLInputElement>('li input'));
  /** Each box as drawn, with how its line is (crossed out or not), and as the document has it. */
  const drawn = (editor: Editor) =>
    boxes(editor).map((box) => {
      const item = box.closest('li') as HTMLLIElement;
      expect(item.dataset['checked']).toBe(String(box.checked));

      return box.checked;
    });
  const stored = (editor: Editor) => {
    const checked: boolean[] = [];
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'taskItem') {
        checked.push(node.attrs['checked'] === true);
      }
    });

    return checked;
  };
  const press = (editor: Editor, at = 0) => boxes(editor)[at]?.click();
  const own = (status: ReferenceState['status'] = 'open'): ReferenceState => ({ access: true, status, own: true });

  beforeEach(() => {
    vi.useFakeTimers();
    tasks = { t1: own() };
    notices = [];
    opened = [];
    setDone = vi.fn(async () => undefined);
    resolve = vi.fn(async (ids) => Object.fromEntries(ids.flatMap((id) => (tasks[id] ? [[id, tasks[id]]] : []))));
    provider = { search: async () => [], resolve, setDone };
  });

  afterEach(() => {
    editors.splice(0).forEach((editor) => editor.destroy());
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows whether the task is done, and writes nothing of it into the document', async () => {
    tasks = { t1: own('done'), t2: own('open'), t3: own('closed') };
    const editor = await open(
      list(todo(false, line(text('One '), task('t1'))), todo(true, line(task('t2'))), todo(true, line(task('t3')))),
    );

    expect(drawn(editor)).toEqual([true, false, true]);
    expect(stored(editor)).toEqual([false, true, true]);
    // Drawn again with a change in the item, it stays as the task is.
    editor.commands.insertContentAt(3, 'Now ');
    expect(drawn(editor)).toEqual([true, false, true]);
    expect(setDone).not.toHaveBeenCalled();
  });

  it('ticked, tells the host a few seconds later, and the task reads as done from then on', async () => {
    const editor = await open(list(todo(false, line(text('Call '), task('t1', 'Call Mai')))));
    press(editor);
    expect([drawn(editor), stored(editor)]).toEqual([[true], [true]]);
    await settle(TICK_WAIT - 1);
    expect(setDone).not.toHaveBeenCalled();

    await settle(1);
    expect(setDone.mock.calls).toEqual([['t1', true]]);
    expect(drawn(editor)).toEqual([true]);
    expect(editor.view.dom.querySelector('.zre-chip--done')?.textContent).toBe('Call Mai, done');
    expect(notices).toEqual([]);
    await settle(60_000);
    expect(setDone).toHaveBeenCalledTimes(1);
  });

  it('unticked, opens the task again, though the document never had the tick', async () => {
    tasks = { t1: own('done') };
    const editor = await open(list(todo(false, line(task('t1')))));
    press(editor);
    expect(drawn(editor)).toEqual([false]);
    await settle(TICK_WAIT);

    expect(setDone.mock.calls).toEqual([['t1', false]]);
    expect(drawn(editor)).toEqual([false]);
  });

  it('taken back in time, says nothing of it; of several presses, it tells the last', async () => {
    const editor = await open(list(todo(false, line(task('t1')))));
    press(editor);
    await settle(TICK_WAIT - 500);
    press(editor);
    await settle(60_000);
    expect(setDone).not.toHaveBeenCalled();
    expect(drawn(editor)).toEqual([false]);

    press(editor);
    press(editor);
    press(editor);
    await settle(TICK_WAIT);
    expect(setDone.mock.calls).toEqual([['t1', true]]);
  });

  describe('for a page that may be closed at once', () => {
    let told: [string, boolean | null][];

    beforeEach(() => {
      told = [];
      provider.ticked = (...tick) => told.push(tick);
    });

    it('says what a task is to be at each press, and that it is settled once the host has answered', async () => {
      const editor = await open(list(todo(false, line(task('t1')))));
      expect(told).toEqual([]);
      press(editor);
      expect(told).toEqual([['t1', true]]);

      let answer: () => void = () => undefined;
      setDone.mockImplementationOnce(() => new Promise((done) => (answer = () => done(undefined))));
      await settle(TICK_WAIT);
      expect(told).toHaveLength(1);
      // The answer is waited for though the editor is gone.
      editor.destroy();
      answer();
      await settle();
      expect(told).toEqual([
        ['t1', true],
        ['t1', null],
      ]);
    });

    it('says so too of a slip that is never passed on, and of a tick the host refused', async () => {
      const editor = await open(list(todo(false, line(task('t1')))));
      press(editor);
      press(editor);
      await settle(TICK_WAIT);
      expect(setDone).not.toHaveBeenCalled();
      expect(told).toEqual([
        ['t1', true],
        ['t1', false],
        ['t1', null],
      ]);

      told.length = 0;
      setDone.mockRejectedValueOnce(new Error('No connection'));
      press(editor);
      await settle(TICK_WAIT);
      expect(told).toEqual([
        ['t1', true],
        ['t1', null],
      ]);
    });

    it('says nothing is settled while a later press still waits', async () => {
      const editor = await open(list(todo(false, line(task('t1')))));
      let answer: () => void = () => undefined;
      setDone.mockImplementationOnce(() => new Promise((done) => (answer = () => done(undefined))));
      press(editor);
      await settle(TICK_WAIT);
      press(editor);
      answer();
      await settle();
      expect(told).toEqual([
        ['t1', true],
        ['t1', false],
      ]);

      await settle(TICK_WAIT);
      expect(setDone.mock.calls).toEqual([
        ['t1', true],
        ['t1', false],
      ]);
      expect(told.at(-1)).toEqual(['t1', null]);
    });
  });

  it('takes the state the host gives back over its own guess', async () => {
    setDone.mockResolvedValue({ access: true, status: 'done', label: 'Call Mai (round 2)', own: true });
    const editor = await open(list(todo(false, line(task('t1', 'Call Mai')))));
    press(editor);
    await settle(TICK_WAIT);

    expect(editor.view.dom.querySelector('.zre-chip__label')?.textContent).toBe('Call Mai (round 2)');
  });

  describe('where the host cannot', () => {
    const refused = (name: string) => Object.assign(new Error('403: secret'), { name });

    it.each([
      ['NotAllowedError', "You can't change this task."],
      ['HttpErrorResponse', "Couldn't update the task. Check your connection and try again."],
    ])('puts the tick back, in the document too, and says why (%s)', async (name, said) => {
      setDone.mockRejectedValue(refused(name));
      const editor = await open(list(todo(false, line(task('t1')))));
      press(editor);
      await settle(TICK_WAIT);

      expect([drawn(editor), stored(editor)]).toEqual([[false], [false]]);
      expect(notices).toEqual([{ text: said, undo: false }]);
      // It was no step of theirs to undo: the first Undo would tick it again.
      editor.commands.undo();
      expect(stored(editor)).toEqual([false]);
      editor.commands.undo();
      expect(stored(editor)).toEqual([false]);
      await settle(60_000);
      expect(setDone).toHaveBeenCalledTimes(1);
    });

    it('leads to the task where it has to be done there', async () => {
      tasks = { t1: own('done') };
      setDone.mockRejectedValue(refused('InvalidStateError'));
      const editor = await open(list(todo(true, line(task('t1')))));
      press(editor);
      await settle(TICK_WAIT);

      expect([drawn(editor), stored(editor)]).toEqual([[true], [true]]);
      const [notice] = notices;
      expect(notice).toMatchObject({
        text: 'This task can only be changed on its own page.',
        action: { label: 'Open' },
      });
      notice?.action?.run({ refocus: false });
      expect(opened).toEqual([{ kind: 'task', id: 't1' }]);
    });

    it('takes a host that throws, or rejects with nothing, the same way', async () => {
      const editor = await open(list(todo(false, line(task('t1')))));
      for (const fail of [
        () => {
          throw refused('Error');
        },
        () => Promise.reject(undefined),
      ]) {
        setDone.mockImplementationOnce(fail);
        press(editor);
        await settle(TICK_WAIT);
        expect(stored(editor)).toEqual([false]);
      }
      expect(notices).toHaveLength(2);
    });

    it('waits for a word being composed before it puts the tick back', async () => {
      setDone.mockRejectedValue(refused('NotAllowedError'));
      const editor = await open(list(todo(false, line(task('t1')))));
      press(editor);
      const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
      await settle(TICK_WAIT);
      expect(stored(editor)).toEqual([true]);

      composing.mockReturnValue(false);
      editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'));
      await settle(1);
      expect(stored(editor)).toEqual([false]);
    });
  });

  it('keeps a tick as it was pressed while the answer to a question from before it comes', async () => {
    const editor = await open(list(todo(false, line(task('t1')))));
    // Back in the app after a while: the task is asked about anew, and the answer takes its time.
    await vi.advanceTimersByTimeAsync(120_000);
    let answer: () => void = () => undefined;
    resolve.mockImplementationOnce(
      (ids) =>
        new Promise((told) => (answer = () => told(Object.fromEntries(ids.map((id) => [id, own('open')] as const))))),
    );
    const asked = resolve.mock.calls.length;
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(100);
    expect(resolve.mock.calls.length).toBe(asked + 1);
    press(editor);
    expect(drawn(editor)).toEqual([true]);
    await vi.advanceTimersByTimeAsync(300);
    answer();
    await settle();
    expect(drawn(editor)).toEqual([true]);
    await settle(1_000);
    expect(drawn(editor)).toEqual([true]);
    expect(setDone).not.toHaveBeenCalled();
    await settle(TICK_WAIT);
    expect(setDone).toHaveBeenCalledExactlyOnceWith('t1', true);
    expect(drawn(editor)).toEqual([true]);
  });

  it('passes on a tick from before the task had said whose it is, the caret elsewhere by then', async () => {
    let answer: () => void = () => undefined;
    resolve.mockImplementationOnce(
      (ids) =>
        new Promise((told) => (answer = () => told(Object.fromEntries(ids.map((id) => [id, own('open')] as const))))),
    );
    const editor = await open(list(todo(false, line(task('t1')))), line(text('Next')));
    press(editor);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    answer();
    await settle();
    expect([drawn(editor), stored(editor)]).toEqual([[true], [true]]);
    await settle(TICK_WAIT);

    expect(setDone).toHaveBeenCalledExactlyOnceWith('t1', true);
  });

  it('does so for each task, though another has said so long before', async () => {
    let answer: () => void = () => undefined;
    resolve.mockImplementation((ids) =>
      ids.includes('t2')
        ? new Promise((told) => (answer = () => told({ t2: own('open') })))
        : Promise.resolve({ t1: own('open') }),
    );
    const editor = await open(list(todo(false, line(task('t1')))), line(text('Next')));
    const end = editor.state.doc.content.size;
    editor.commands.insertContentAt(end, list(todo(false, line(task('t2')))));
    await settle();
    press(editor, 1);
    editor.commands.setTextSelection(end - 1);
    answer();
    await settle(TICK_WAIT);

    expect(setDone).toHaveBeenCalledExactlyOnceWith('t2', true);
    expect(drawn(editor)).toEqual([false, true]);
  });

  it('passes on what was pressed while the last was on its way, in order', async () => {
    let done: () => void = () => undefined;
    setDone.mockImplementationOnce(() => new Promise<void>((finish) => (done = finish)));
    const editor = await open(list(todo(false, line(task('t1')))));
    press(editor);
    await settle(TICK_WAIT);
    press(editor);
    await settle(TICK_WAIT);
    expect(setDone.mock.calls).toEqual([['t1', true]]);

    done();
    await settle();
    expect(setDone.mock.calls).toEqual([
      ['t1', true],
      ['t1', false],
    ]);
    expect(drawn(editor)).toEqual([false]);
  });

  it.each([
    [
      'the page is hidden',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
    ['the page goes', () => window.dispatchEvent(new Event('pagehide'))],
    ['the editor goes', (editor: Editor) => editor.destroy()],
  ])('waits no longer once %s', async (_, leave) => {
    const editor = await open(list(todo(false, line(task('t1')))));
    press(editor);
    leave(editor);

    expect(setDone.mock.calls).toEqual([['t1', true]]);
    await settle(60_000);
    expect(setDone).toHaveBeenCalledTimes(1);
  });

  it('passes on an undo of a tick, and a redo', async () => {
    const editor = await open(list(todo(false, line(task('t1')))));
    press(editor);
    await settle(TICK_WAIT);
    editor.commands.undo();
    await settle(TICK_WAIT);
    editor.commands.redo();
    await settle(TICK_WAIT);

    expect(setDone.mock.calls).toEqual([
      ['t1', true],
      ['t1', false],
      ['t1', true],
    ]);
  });

  describe('leaves alone', () => {
    it('a task somebody linked by hand, and any where the host passes nothing on', async () => {
      tasks = { t1: { access: true, status: 'done' }, t2: own('done') };
      const editor = await open(list(todo(false, line(task('t1')))));
      press(editor);
      await settle(60_000);
      expect([drawn(editor), stored(editor)]).toEqual([[true], [true]]);
      expect(setDone).not.toHaveBeenCalled();

      delete provider.setDone;
      const other = await open(list(todo(false, line(task('t2')))));
      expect(drawn(other)).toEqual([false]);
    });

    it('a to-do with two tasks of its own, one whose task stands under it, and a second with the same task', async () => {
      tasks = { t1: own('done'), t2: own('done'), t3: own('done'), t4: own('done') };
      const editor = await open(
        list(
          todo(false, line(task('t1'), text(' '), task('t2'))),
          todo(false, line(text('Outer')), list(todo(false, line(task('t3'))))),
          todo(false, line(text('Outer')), line(task('t4'))),
          todo(false, line(task('t3'))),
        ),
      );

      // In the order they stand: two tasks, the outer one, its own nested one, a task on the second line, the copy.
      expect(drawn(editor)).toEqual([false, false, true, false, false]);
    });

    it('a tick that is no more: its line deleted before the host was told', async () => {
      const editor = await open(list(todo(false, line(task('t1')))), line(text('After')));
      press(editor);
      editor.commands.deleteRange({ from: 0, to: editor.state.doc.child(0).nodeSize });
      await settle(60_000);

      expect(setDone).not.toHaveBeenCalled();
    });
  });

  describe('in a live note', () => {
    const content = [list(todo(false, line(text('Call '), task('t1'))))];
    const live = async () => {
      const mine = new Doc();
      const theirs = new Doc();
      seedYDoc(mine, { type: 'doc', content });
      applyUpdate(theirs, encodeStateAsUpdate(mine));
      const open = (doc: Doc, id: string) =>
        build(null, {
          extensions: collaborationExtensions({
            doc,
            field: 'zdoc',
            provider: { awareness: new Awareness(doc) },
            user: { id, name: id, color: '#2563eb' },
          }),
        });
      const editor = open(mine, 'an');
      const other = open(theirs, 'mai');
      mine.on(
        'update',
        (update: Uint8Array, origin: unknown) => origin !== 'wire' && applyUpdate(theirs, update, 'wire'),
      );
      theirs.on(
        'update',
        (update: Uint8Array, origin: unknown) => origin !== 'wire' && applyUpdate(mine, update, 'wire'),
      );
      await settle();

      return { editor, other, theirs };
    };

    it("leaves somebody else's tick for them to pass on, shows it, and asks what became of the task", async () => {
      const { editor, other } = await live();
      setDone.mockImplementation(async (id, done) => {
        tasks = { [id]: own(done ? 'done' : 'open') };
      });
      resolve.mockClear();
      press(other);
      expect([drawn(editor), drawn(other)]).toEqual([[true], [true]]);
      await settle(OTHERS_WAIT);

      expect(setDone).toHaveBeenCalledTimes(1);
      expect(resolve).toHaveBeenCalled();
      expect([drawn(editor), drawn(other)]).toEqual([[true], [true]]);
      expect(editor.view.dom.querySelector('.zre-chip--done')).not.toBeNull();
    });

    it('shows the task as it is again where their tick never reached it', async () => {
      const { editor, other, theirs } = await live();
      other.destroy();
      // An app that knows nothing of it ticks the to-do alone.
      ((theirs.getXmlFragment('zdoc').get(0) as XmlElement).get(0) as XmlElement).setAttribute(
        'checked',
        true as never,
      );
      expect([drawn(editor), stored(editor)]).toEqual([[true], [true]]);
      await settle(OTHERS_WAIT);

      expect([drawn(editor), stored(editor)]).toEqual([[false], [true]]);
      expect(setDone).not.toHaveBeenCalled();
    });

    it('takes back what waits when somebody else changes the tick meanwhile', async () => {
      const { editor, other } = await live();
      const told = vi.fn();
      provider.ticked = told;
      press(editor);
      await settle(1_000);
      press(other);
      expect([stored(editor), stored(other)]).toEqual([[false], [false]]);
      await settle(60_000);

      expect(setDone).not.toHaveBeenCalled();
      expect(drawn(editor)).toEqual([false]);
      expect(told.mock.calls.slice(0, 2)).toEqual([
        ['t1', true],
        ['t1', null],
      ]);
    });

    it('passes on their own undo there too', async () => {
      const { editor } = await live();
      press(editor);
      await settle(TICK_WAIT);
      editor.commands.undo();
      await settle(TICK_WAIT);

      expect(setDone.mock.calls).toEqual([
        ['t1', true],
        ['t1', false],
      ]);
    });
  });

  it('says what it has to in Vietnamese, which comes with it', async () => {
    await open(list(todo(false, line(task('t1')))));

    expect(editorWord('vi', 'rich-editor.todo-task-not-allowed')).toBe('Bạn không có quyền cập nhật việc này.');
  });
});
