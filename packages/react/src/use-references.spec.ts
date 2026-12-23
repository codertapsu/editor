import type { Editor, JSONContent } from '@tiptap/core';

import { SHEET_SEARCH_DELAY_MS } from './mobile/reference-sheet.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MentionCandidate } from './models/mention-candidate.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { ReferenceItem } from './models/reference-item.model.js';
import type { ReferenceProvider } from './models/reference-provider.model.js';
import type { ReferenceState } from './models/reference-state.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the chips' code loads, searches answer. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { id, label, kind },
});

const TASKS: ReferenceItem[] = [
  { id: 't-1', label: 'Plan the launch', detail: 'Website' },
  { id: 't-2', label: 'Write the release notes', detail: 'Website' },
  { id: 't-3', label: 'Order the banners' },
];
const NOTES: ReferenceItem[] = [
  { id: 'n-1', label: 'Meeting notes' },
  { id: 'n-2', label: 'Launch checklist' },
];
const PEOPLE: MentionCandidate[] = [
  { id: 'mai', name: 'Mai Võ' },
  { id: 'an', name: 'An Trần' },
];

/** A provider that finds by part of a label, and resolves what `states` says. */
function fakeProvider(items: readonly ReferenceItem[], states: Record<string, ReferenceState> = {}) {
  const searched: { query: string; signal: AbortSignal }[] = [];
  const provider: ReferenceProvider = {
    search: (query, { signal }) => {
      searched.push({ query, signal });
      const wanted = query.toLowerCase();

      return Promise.resolve(items.filter((item) => item.label.toLowerCase().includes(wanted)));
    },
    resolve: (ids) =>
      Promise.resolve(
        Object.fromEntries(
          ids.flatMap((id) => {
            const state = states[id];

            return state ? [[id, state] as const] : [];
          }),
        ),
      ),
  };

  return { provider, searched };
}

/** Types into a field as a person does: React reads the input event. */
function typeInto(field: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('chips in the editor: their row, and the entries in "+" and "/"', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
    Reflect.deleteProperty(HTMLInputElement.prototype, 'showPicker');
  });

  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const mount = async (content: JSONContent[], host: EditorHost, props: Partial<RichEditorProps> = {}) => {
    mounted = mountEditor(element, { host, profile: 'note', defaultValue: { type: 'doc', content }, ...props });
    await until(() => mounted?.handle != null);

    return editorOf();
  };
  const line = () => editorOf().getJSON().content?.[0]?.content ?? [];
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';

  const dockButton = (label: string) =>
    element.querySelector<HTMLButtonElement>(`.zre-dock button[aria-label="${label}"]`);
  const rowLabels = () =>
    Array.from(element.querySelectorAll('.zre-dock__row button'), (button) => button.getAttribute('aria-label'));
  const chips = () => Array.from(element.querySelectorAll<HTMLElement>('.ProseMirror [data-type="mention"]'));
  const press = (target: HTMLElement | undefined) =>
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  /** A click on the chip, then Change in its row. */
  const change = async (target: HTMLElement | undefined) => {
    press(target);
    await until(() => dockButton('Change') !== null);
    dockButton('Change')?.click();
  };

  const sheet = (title: string) => document.querySelector(`[role="dialog"][aria-label="${title}"]`);
  const field = () => document.querySelector<HTMLInputElement>('.zre-reference-sheet__search');
  const results = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.zre-reference-sheet__option'));
  const result = (label: string) =>
    results().find((option) => option.querySelector('.zre-reference-sheet__label')?.textContent === label);
  const listed = () =>
    results().map((option) => [
      option.querySelector('.zre-reference-sheet__label')?.textContent,
      option.querySelector('.zre-reference-sheet__detail')?.textContent,
    ]);
  const said = () => document.querySelector('.zre-reference-sheet__empty')?.textContent ?? '';

  const picker = () => document.querySelector<HTMLInputElement>('.zre-date-picker');
  const pickDay = (day: string) => {
    const input = picker();
    if (input) {
      input.value = day;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  it('brings up a chip’s row with a click: Open where the host opens chips, Change where it can be found again, Remove', async () => {
    const opened = vi.fn();
    const tasks = fakeProvider(TASKS);
    const editor = await mount(
      [
        p(
          text('Xem '),
          chip('task', 't-1', 'Plan the launch'),
          text(' và '),
          chip('date', '2026-12-22', 'Tue 22 Dec 2026'),
          text(' với '),
          chip('user', 'mai', 'Mai Võ'),
        ),
      ],
      { references: { task: tasks.provider }, openReference: opened },
    );
    press(chips()[0]);
    await until(() => rowLabels().includes('Remove'));

    expect(rowLabels()).toEqual(['Back', 'Open', 'Change', 'Remove']);
    // The caret just after the chip.
    expect(editor.state.selection.from).toBe(6);
    dockButton('Open')?.click();
    expect(opened).toHaveBeenCalledWith({ kind: 'task', id: 't-1' });

    // A day has no Open: opening it would be changing it.
    press(chips()[1]);
    await until(() => !rowLabels().includes('Open'));
    expect(rowLabels()).toEqual(['Back', 'Change', 'Remove']);

    // A person, with no people to pick from: no Change.
    press(chips()[2]);
    await until(() => rowLabels().includes('Open'));
    expect(rowLabels()).toEqual(['Back', 'Open', 'Remove']);

    dockButton('Back')?.click();
    await until(() => !rowLabels().includes('Remove'));
  });

  it('offers no Open without a way to open chips, and no Change without the provider', async () => {
    await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))], {});
    press(chips()[0]);
    await until(() => rowLabels().includes('Remove'));

    expect(rowLabels()).toEqual(['Back', 'Remove']);
  });

  it('offers no Open for a chip the host may not be asked to open: another kind, or a longer id', async () => {
    const opened = vi.fn();
    await mount(
      [p(text('Xem '), chip('settings', 'danger', 'Odd one'), text(' '), chip('task', 'x'.repeat(129), 'Long'))],
      {
        openReference: opened,
      },
    );
    press(chips()[0]);
    await until(() => rowLabels().includes('Remove'));
    expect(rowLabels()).toEqual(['Back', 'Remove']);

    press(chips()[1]);
    await until(() => rowLabels().length === 2 && editorOf().state.selection.from === 8);
    expect(rowLabels()).toEqual(['Back', 'Remove']);
    expect(opened).not.toHaveBeenCalled();
  });

  it('removes a chip, and one of the spaces around it', async () => {
    await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'), text(' nhé'))], {});
    press(chips()[0]);
    await until(() => dockButton('Remove') !== null);
    dockButton('Remove')?.click();
    await until(() => chips().length === 0);

    expect(line()).toEqual([text('Xem nhé')]);
    await until(() => !rowLabels().includes('Remove'));
  });

  it('changes a task found in the search sheet, in its place, followed through a change made meanwhile', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'), text(' nhé'))], {
      references: { task: tasks.provider },
    });
    await change(chips()[0]);
    await until(() => results().length === 3);

    expect(sheet('Link a task')).not.toBeNull();
    expect(field()?.placeholder).toBe('Search tasks');
    expect(document.activeElement).toBe(field());
    // What the provider offers for nothing typed: its recent tasks.
    expect(tasks.searched.map((call) => call.query)).toEqual(['']);
    expect(listed()).toEqual([
      ['Plan the launch', 'Website'],
      ['Write the release notes', 'Website'],
      ['Order the banners', undefined],
    ]);

    // A collaborator writes before the chip meanwhile.
    editor.commands.insertContentAt(1, 'Mai: ');
    result('Write the release notes')?.click();
    await until(() => sheet('Link a task') === null);

    expect(line()).toEqual([text('Mai: Xem '), chip('task', 't-2', 'Write the release notes'), text(' nhé')]);
    // The caret just after the new chip.
    expect(editor.state.selection.from).toBe(11);
  });

  it('says that it could not search, as it opens too, and never that nothing was found then', async () => {
    const notes = fakeProvider(NOTES);
    const search = vi.fn(notes.provider.search).mockRejectedValueOnce(new Error('offline'));
    await mount([p(text('Đọc '), chip('note', 'n-1', 'Meeting notes'))], { references: { note: { search } } });
    await change(chips()[0]);
    const failed = "Couldn't search right now. Check your connection.";
    await until(() => said() === failed);
    expect(results()).toHaveLength(0);

    typeInto(field()!, 'launch');
    await until(() => results().length === 1);
    expect(said()).toBe('');

    // What it showed goes with the search that failed: it answers something else.
    search.mockRejectedValueOnce(new Error('offline'));
    typeInto(field()!, 'launches');
    await until(() => said() === failed);
    expect(results()).toHaveLength(0);
  });

  it('searches once typing pauses, aborting the search before; says when nothing is found; Enter takes the first', async () => {
    const notes = fakeProvider(NOTES);
    await mount([p(text('Đọc '), chip('note', 'n-1', 'Meeting notes'))], { references: { note: notes.provider } });
    await change(chips()[0]);
    await until(() => results().length === 2);
    expect(field()?.placeholder).toBe('Search notes');
    const [opening] = notes.searched;

    typeInto(field()!, 'l');
    typeInto(field()!, 'la');
    typeInto(field()!, 'zz');
    expect(opening?.signal.aborted).toBe(true);
    // The list keeps what it shows until the next answer.
    expect(results()).toHaveLength(2);
    expect(said()).toBe('');
    await until(() => said() === 'Nothing found');
    expect(notes.searched.map((call) => call.query)).toEqual(['', 'zz']);
    expect(results()).toHaveLength(0);

    typeInto(field()!, 'launch');
    await pause(SHEET_SEARCH_DELAY_MS / 2);
    expect(notes.searched).toHaveLength(2);
    await until(() => results().length === 1);
    expect(said()).toBe('');

    // Enter while a keyboard composes commits its word: nothing is chosen.
    field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    await pause(20);
    expect(sheet('Link a note')).not.toBeNull();
    expect(line()).toEqual([text('Đọc '), chip('note', 'n-1', 'Meeting notes')]);
    field()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await until(() => sheet('Link a note') === null);

    expect(line()).toEqual([text('Đọc '), chip('note', 'n-2', 'Launch checklist')]);
  });

  it('never shows what a search a newer one replaced answers late', async () => {
    const opening: { answer?: (items: ReferenceItem[]) => void } = {};
    const provider: ReferenceProvider = {
      search: (query) =>
        query === ''
          ? new Promise((resolve) => {
              opening.answer = resolve;
            })
          : Promise.resolve(NOTES.filter((note) => note.label.toLowerCase().includes(query))),
    };
    await mount([p(text('Đọc '), chip('note', 'n-1', 'Meeting notes'))], { references: { note: provider } });
    await change(chips()[0]);
    await until(() => opening.answer !== undefined);
    typeInto(field()!, 'launch');
    await until(() => results().length === 1);

    opening.answer?.(NOTES);
    await pause(20);
    expect(listed()).toEqual([['Launch checklist', undefined]]);
  });

  it('leaves alone a chip that is gone by the time another is chosen for it, whatever chips are left', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount(
      [p(text('Xem '), chip('task', 't-1', 'Plan the launch'), text(' và '), chip('note', 'n-1', 'Meeting notes'))],
      { references: { task: tasks.provider } },
    );
    await change(chips()[0]);
    await until(() => results().length === 3);

    editor.commands.deleteRange({ from: 5, to: 6 });
    result('Write the release notes')?.click();
    await until(() => sheet('Link a task') === null);

    expect(line()).toEqual([text('Xem  và '), chip('note', 'n-1', 'Meeting notes')]);
  });

  it('changes nothing once the editor stopped taking edits, and says so', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Xem '), chip('task', 't-1', 'Plan the launch'))], {
      references: { task: tasks.provider },
    });
    await change(chips()[0]);
    await until(() => results().length === 3);

    mounted?.update({ readOnly: true });
    await until(() => !editor.isEditable);
    result('Write the release notes')?.click();
    await until(() => notice() === "This can't be edited right now.");

    expect(sheet('Link a task')).toBeNull();
    expect(line()).toEqual([text('Xem '), chip('task', 't-1', 'Plan the launch')]);
  });

  it('changes a person by searching the people "@" lists', async () => {
    await mount([p(text('Hỏi '), chip('user', 'mai', 'Mai Võ'))], {}, { mentions: { initialData: PEOPLE } });
    await change(chips()[0]);
    await until(() => sheet('Mention someone') !== null && results().length === 2);
    result('An Trần')?.click();
    await until(() => sheet('Mention someone') === null);

    expect(line()).toEqual([text('Hỏi '), chip('user', 'an', 'An Trần')]);
  });

  it('changes a day with the date picker open on it, storing the new one in the editor’s language', async () => {
    const showPicker = vi.fn();
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: showPicker });
    const vietnamese = { locale: () => 'vi', subscribe: () => () => undefined };
    await mount([p(text('Hạn '), chip('date', '2026-12-22', 'Thứ 3, 22/12/2026'), text(' nhé'))], {
      i18n: vietnamese,
      openReference: vi.fn(),
    });
    press(chips()[0]);
    await until(() => dockButton('Đổi') !== null);

    expect(rowLabels()).toEqual(['Quay lại', 'Đổi', 'Gỡ']);
    dockButton('Đổi')?.click();
    await until(() => picker() !== null);
    expect(showPicker).toHaveBeenCalledTimes(1);
    expect(picker()?.value).toBe('2026-12-22');
    expect(picker()?.getAttribute('aria-label')).toBe('Ngày');
    pickDay('2026-12-25');

    expect(picker()).toBeNull();
    expect(line()).toEqual([text('Hạn '), chip('date', '2026-12-25', 'Thứ 6, 25/12/2026'), text(' nhé')]);
  });

  it('offers the chip the caret is after in the dock, by the words it shows now', async () => {
    const tasks = fakeProvider(TASKS, {
      't-1': { access: true, label: 'Plan the launch, v2' },
      't-9': { access: false },
    });
    const editor = await mount(
      [p(chip('task', 't-1', 'Plan the launch'), text(' và '), chip('task', 't-9', 'Secret plan'))],
      { references: { task: tasks.provider } },
    );
    await until(() => chips()[1]?.textContent === 'No access');

    // Named by those words, and by what it opens.
    editor.commands.setTextSelection(2);
    await until(() => dockButton('Plan the launch, v2: options') !== null);
    expect(dockButton('Plan the launch, v2: options')?.textContent).toBe('Plan the launch, v2');
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    await until(() => dockButton('No access: options') !== null);
    expect(dockButton('Plan the launch, v2: options')).toBeNull();
    dockButton('No access: options')?.click();
    await until(() => rowLabels().includes('Remove'));

    // Nowhere after a chip: neither its button nor its row.
    editor.commands.setTextSelection(1);
    await until(() => dockButton('No access: options') === null && !rowLabels().includes('Remove'));
  });

  it('gives that button its kind’s icon, and "@" for a person or a kind the editor does not know', async () => {
    const editor = await mount(
      [
        p(
          chip('task', 't-1', 'Plan the launch'),
          text(' '),
          chip('constructor', 'x-1', 'Odd one'),
          text(' '),
          chip('user', 'mai', 'Mai Võ'),
        ),
      ],
      {},
    );
    const icon = (label: string) => dockButton(`${label}: options`)?.querySelector('svg')?.getAttribute('data-icon');

    editor.commands.setTextSelection(2);
    await until(() => icon('Plan the launch') != null);
    expect(icon('Plan the launch')).toBe('task_alt');
    editor.commands.setTextSelection(4);
    await until(() => icon('@Odd one') != null);
    expect(icon('@Odd one')).toBe('alternate_email');
    editor.commands.setTextSelection(6);
    await until(() => icon('@Mai Võ') != null);
    expect(icon('@Mai Võ')).toBe('alternate_email');
  });

  it('opens a chip with a click in a read-only editor, which has no row', async () => {
    const opened = vi.fn();
    await mount([p(text('Xem '), chip('note', 'n-1', 'Meeting notes'))], { openReference: opened }, { readOnly: true });
    press(chips()[0]);

    expect(opened).toHaveBeenCalledWith({ kind: 'note', id: 'n-1' });
    expect(element.querySelector('.zre-dock')).toBeNull();
  });

  // The entries for people who type no trigger.

  const toEnd = (editor: Editor) => editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  const openInsert = async () => {
    dockButton('Insert')?.click();
    await until(() => sheet('Insert') !== null);
  };
  const closeInsert = async () => {
    document.querySelector<HTMLButtonElement>('.zre-sheet__close')?.click();
    await until(() => sheet('Insert') === null);
  };
  const insertItem = (id: string) => document.querySelector<HTMLButtonElement>(`.zre-sheet__item[data-item="${id}"]`);
  /** An entry's label and hint. */
  const insertWords = (id: string) =>
    Array.from(insertItem(id)?.querySelectorAll('span, small') ?? [], (part) => part.textContent);
  const insertIds = () =>
    Array.from(document.querySelectorAll('.zre-sheet__item'), (item) => item.getAttribute('data-item'));

  it('offers "Link a task" and "Link a note" in "+" only with their provider, and "Date" with mentions, last', async () => {
    const tasks = fakeProvider(TASKS);
    const notes = fakeProvider(NOTES);
    const editor = await mount([p(text('Hỏi về '))], { references: { task: tasks.provider } });
    toEnd(editor);
    await openInsert();

    expect(insertIds().slice(-2)).toEqual(['task', 'date']);
    expect(insertWords('task')).toEqual(['Link a task', 'Searches the tasks, to link one']);
    expect(insertWords('date')).toEqual(['Date', 'Picks a day from the calendar']);
    expect(insertItem('note')).toBeNull();

    await closeInsert();
    mounted?.update({ host: { references: { task: tasks.provider, note: notes.provider } } });
    await openInsert();
    expect(insertIds().slice(-3)).toEqual(['task', 'note', 'date']);
    expect(insertWords('note')).toEqual(['Link a note', 'Searches the notes, to link one']);

    await closeInsert();
    mounted?.update({ host: {} });
    await openInsert();
    expect(insertIds().filter((id) => id === 'task' || id === 'note' || id === 'date')).toEqual(['date']);
  });

  it('offers no chip where none can go: code, a section’s title', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount(
      [
        { type: 'codeBlock', content: [text('let a = 1;')] },
        {
          type: 'details',
          content: [
            { type: 'detailsSummary', content: [text('Ý chính')] },
            { type: 'detailsContent', content: [p(text('Chi tiết'))] },
          ],
        },
      ],
      { references: { task: tasks.provider } },
    );
    editor.commands.setTextSelection(3);
    await openInsert();

    expect(insertIds()).not.toContain('task');
    expect(insertIds()).not.toContain('date');

    await closeInsert();
    // In the section's title.
    const title = editor.state.doc.firstChild?.nodeSize ?? 0;
    editor.commands.setTextSelection(title + 4);
    expect(editor.state.selection.$from.parent.type.name).toBe('detailsSummary');
    await openInsert();
    expect(insertIds()).not.toContain('task');
    expect(insertIds()).not.toContain('date');

    await closeInsert();
    // In the section's body, where one can go.
    editor.commands.setTextSelection(title + 14);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    await openInsert();
    expect(insertIds().slice(-2)).toEqual(['task', 'date']);
  });

  it('links a task found in the sheet where "+" was opened, followed through a change made meanwhile', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Hỏi về'))], { references: { task: tasks.provider } });
    toEnd(editor);
    await openInsert();
    insertItem('task')?.click();
    await until(() => results().length === 3);
    expect(sheet('Link a task')).not.toBeNull();

    // A collaborator writes before the place meanwhile.
    editor.commands.insertContentAt(1, 'Mai: ');
    result('Plan the launch')?.click();
    await until(() => sheet('Link a task') === null);

    // A space before it after a word, and one after it.
    expect(line()).toEqual([text('Mai: Hỏi về '), chip('task', 't-1', 'Plan the launch'), text(' ')]);
    expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
  });

  it('links a task from "/" in place of what was typed for it', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Xem'))], { references: { task: tasks.provider } });
    toEnd(editor);
    // The "/" list shows while the editor has focus.
    editor.view.dom.dispatchEvent(new FocusEvent('focus'));
    editor.view.dispatch(editor.state.tr.insertText(' /task'));
    const option = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((each) =>
        each.textContent?.includes('Link a task'),
      );
    await until(() => option() !== undefined);
    option()?.click();
    await until(() => results().length === 3);

    // "/task" stays until the chip takes its place.
    expect(line()).toEqual([text('Xem /task')]);
    result('Write the release notes')?.click();
    await until(() => sheet('Link a task') === null);

    expect(line()).toEqual([text('Xem '), chip('task', 't-2', 'Write the release notes'), text(' ')]);
  });

  it('puts nothing in where the place became code meanwhile', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Hỏi về '))], { references: { task: tasks.provider } });
    toEnd(editor);
    await openInsert();
    insertItem('task')?.click();
    await until(() => results().length === 3);

    editor.chain().setTextSelection(2).setCodeBlock().run();
    const before = editor.getJSON();
    expect(before.content?.[0]).toEqual({ type: 'codeBlock', attrs: { language: null }, content: [text('Hỏi về ')] });
    result('Plan the launch')?.click();
    await until(() => sheet('Link a task') === null);

    expect(editor.getJSON()).toEqual(before);
  });

  it('puts nothing in once the editor stopped taking edits, and says so', async () => {
    const tasks = fakeProvider(TASKS);
    const editor = await mount([p(text('Hỏi về '))], { references: { task: tasks.provider } });
    toEnd(editor);
    await openInsert();
    insertItem('task')?.click();
    await until(() => results().length === 3);

    mounted?.update({ readOnly: true });
    await until(() => !editor.isEditable);
    result('Plan the launch')?.click();
    await until(() => notice() === "This can't be edited right now.");

    expect(sheet('Link a task')).toBeNull();
    expect(line()).toEqual([text('Hỏi về ')]);
  });

  it('puts in a day from the browser’s date picker where "+" was opened, stored with its year', async () => {
    const showPicker = vi.fn();
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: showPicker });
    const editor = await mount([p(text('Hạn'))], {});
    toEnd(editor);
    await openInsert();
    insertItem('date')?.click();
    await until(() => picker() !== null);

    expect(showPicker).toHaveBeenCalledTimes(1);
    expect(picker()?.getAttribute('aria-label')).toBe('Date');
    expect(picker()?.value).toBe('');
    pickDay('2026-12-25');

    expect(picker()).toBeNull();
    expect(line()).toEqual([text('Hạn '), chip('date', '2026-12-25', 'Fri 25 Dec 2026'), text(' ')]);
  });

  it('puts nothing in when the date picker closes without a day', async () => {
    const editor = await mount([p(text('Hạn'))], {});
    toEnd(editor);
    await openInsert();
    insertItem('date')?.click();
    await until(() => picker() !== null);

    // Without showPicker, the field itself opens it.
    expect(document.activeElement).toBe(picker());
    picker()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(picker()).toBeNull();
    expect(line()).toEqual([text('Hạn')]);
  });
});
