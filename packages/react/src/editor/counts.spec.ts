import { createSchemaExtensions, textStats } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

import { COUNTS_DELAY_MS, createCounts } from './counts.js';
import { docCounts } from './doc-counts.js';
import { SCHEMA_LOAD } from './schema-ceiling.js';
import { Y_SYNC } from './y-keys.js';

// The counts are editor-core's, a text block at a time: this spy only tells when one is counted.
vi.mock('@codertapsu/editor-core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@codertapsu/editor-core')>();

  return { ...core, textStats: vi.fn(core.textStats) };
});

const counted = () => vi.mocked(textStats).mock.calls.length;
/** The waits started for a count: the editor's view starts timers of its own. */
const waits = () => vi.mocked(window.setTimeout).mock.calls.filter(([, ms]) => ms === COUNTS_DELAY_MS).length;

describe('createCounts', () => {
  let editor: Editor;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(window, 'setTimeout');
    vi.mocked(textStats).mockClear();
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Một hai' }] }] },
    });
  });

  afterEach(() => {
    editor.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const type = (text: string) => editor.commands.insertContentAt(editor.state.doc.content.size - 1, text);

  it('counts a change once the delay is over, with every change made meanwhile', () => {
    const counts = createCounts(editor, () => 'vi');
    const listener = vi.fn();
    counts.subscribe(listener);
    expect(counts.get()).toEqual({ words: 2, characters: 7, readingMinutes: 1 });
    expect(counted()).toBe(1);

    type(' ba');
    vi.advanceTimersByTime(100);
    type(' bốn');
    // One wait for both changes.
    expect(waits()).toBe(1);
    vi.advanceTimersByTime(COUNTS_DELAY_MS - 101);
    // Nothing yet, while typing goes on: the counts shown are the old ones.
    expect(counted()).toBe(1);
    expect(listener).not.toHaveBeenCalled();
    expect(counts.get().words).toBe(2);

    vi.advanceTimersByTime(1);
    expect(counted()).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(counts.get()).toEqual({ words: 4, characters: 14, readingMinutes: 1 });

    // Typing on: one count per delay, not one per keystroke, and never two within one.
    type(' năm');
    vi.advanceTimersByTime(100);
    type(' sáu');
    vi.advanceTimersByTime(COUNTS_DELAY_MS - 101);
    expect(counted()).toBe(2);
    vi.advanceTimersByTime(1);
    expect(counted()).toBe(3);
    expect(counts.get().words).toBe(6);
    expect(waits()).toBe(2);
  });

  it('never counts for a selection that moved, or a transaction that changed nothing', () => {
    const counts = createCounts(editor, () => 'en');
    const listener = vi.fn();
    counts.subscribe(listener);
    const shown = counts.get();
    expect(counted()).toBe(1);

    editor.commands.setTextSelection({ from: 1, to: 4 });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 2)));
    editor.view.dispatch(editor.state.tr.setMeta('anything', true));
    // At a caret, a mark is stored for the next character: no text changes.
    editor.commands.toggleBold();
    // Not even a wait is started.
    expect(waits()).toBe(0);
    vi.advanceTimersByTime(COUNTS_DELAY_MS * 4);

    expect(counted()).toBe(1);
    expect(listener).not.toHaveBeenCalled();
    expect(counts.get()).toBe(shown);
  });

  it('follows a document loaded without an update, as setContent loads it', () => {
    const counts = createCounts(editor, () => 'en');
    const listener = vi.fn();
    counts.subscribe(listener);
    counts.get();

    editor.commands.setContent('<p>One two three</p><p>four</p>', { emitUpdate: false });
    vi.advanceTimersByTime(COUNTS_DELAY_MS);

    expect(listener).toHaveBeenCalledTimes(1);
    // A line for each block: the words of two blocks never run together.
    expect(counts.get()).toEqual({ words: 4, characters: 18, readingMinutes: 1 });
  });

  it('counts a change made after the first read and before the first listener, as React reads first', () => {
    const counts = createCounts(editor, () => 'en');
    // React reads the counts as it draws, and listens once what it drew is in the page.
    expect(counts.get().words).toBe(2);
    type(' ba');
    const listener = vi.fn();
    counts.subscribe(listener);

    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(counts.get().words).toBe(3);
  });

  it('draws nothing again for a change that leaves the numbers as they were', () => {
    const counts = createCounts(editor, () => 'en');
    const listener = vi.fn();
    counts.subscribe(listener);
    const shown = counts.get();

    // "hai" becomes "bay": three letters for three.
    editor.commands.insertContentAt({ from: 5, to: 8 }, 'bay');
    vi.advanceTimersByTime(COUNTS_DELAY_MS);

    expect(counted()).toBe(2);
    expect(listener).not.toHaveBeenCalled();
    expect(counts.get()).toBe(shown);
  });

  it('counts nothing while nobody listens, and what listens next sees the document as it is then', () => {
    const counts = createCounts(editor, () => 'en');
    type(' ba');
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counted()).toBe(0);

    const stop = counts.subscribe(() => undefined);
    expect(counts.get().words).toBe(3);
    stop();
    type(' bốn');
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counted()).toBe(1);

    // Opened again: counted then, not shown as it was.
    counts.subscribe(() => undefined);
    expect(counts.get().words).toBe(4);
  });

  it("shares each count with the host's, which counts the document as it is now", () => {
    const counts = createCounts(editor, () => 'en');
    counts.subscribe(() => undefined);
    counts.get();

    type('!');
    // Asked before the delay is over, as the handle's characterCount asks: the text as it is now.
    expect(docCounts(editor.state.doc, 'en').characters).toBe(8);
    expect(docCounts(editor.state.doc, 'en').characters).toBe(8);
    expect(counted()).toBe(2);

    // The wait ends on the same document: nothing to count again.
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counted()).toBe(2);
    expect(counts.get().characters).toBe(8);
  });

  it('counts in the language given, again when it changes', () => {
    let language = 'en';
    const counts = createCounts(editor, () => language);
    counts.subscribe(() => undefined);
    counts.get();
    expect(vi.mocked(textStats).mock.lastCall?.[1]).toBe('en');

    language = 'vi';
    counts.get();
    expect(vi.mocked(textStats).mock.lastCall?.[1]).toBe('vi');
    expect(counted()).toBe(2);
  });

  it('knows whether the counts it shows came with an edit this person made here', () => {
    const counts = createCounts(editor, () => 'en');
    counts.subscribe(() => undefined);
    counts.get();
    // What the editor opened with.
    expect(counts.byEdit()).toBe(false);

    type(' ba');
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counts.byEdit()).toBe(true);

    // Another person's change, as y-tiptap brings it in.
    editor.view.dispatch(editor.state.tr.insertText('bốn ', 1).setMeta(Y_SYNC, { isChangeOrigin: true }));
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counts.byEdit()).toBe(false);

    // A live note's own undo comes the same way, and is this person's.
    editor.view.dispatch(
      editor.state.tr.insertText('x', 1).setMeta(Y_SYNC, { isChangeOrigin: true, isUndoRedoOperation: true }),
    );
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counts.byEdit()).toBe(true);

    // A document loaded as stored: the host's value, or a draft coming back.
    editor.chain().setMeta(SCHEMA_LOAD, true).setContent('<p>Một hai ba bốn</p>', { emitUpdate: true }).run();
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counts.get().words).toBe(4);
    expect(counts.byEdit()).toBe(false);
  });

  it('stops following the editor once the last listener goes', () => {
    const counts = createCounts(editor, () => 'en');
    const stopOne = counts.subscribe(() => undefined);
    const stopTwo = counts.subscribe(() => undefined);
    counts.get();

    stopOne();
    type(' ba');
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counted()).toBe(2);

    stopTwo();
    const started = waits();
    type(' bốn');
    // Nothing follows the editor any more: no wait starts.
    expect(waits()).toBe(started);
    vi.advanceTimersByTime(COUNTS_DELAY_MS);
    expect(counted()).toBe(2);
  });
});
