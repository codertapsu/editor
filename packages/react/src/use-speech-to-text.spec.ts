import type { Editor, JSONContent } from '@tiptap/core';

import { AiRunError } from './ai-run-error.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RecordingFile } from './models/recording-file.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits on real timers: React commits, the code loads, the host answers. */
async function until(check: () => boolean, tries = 300): Promise<void> {
  for (let tried = 0; !check(); tried += 1) {
    if (tried === tries) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const URL_A = 'https://example.com/a.m4a';
const voice = (src = URL_A, name: string | null = 'Ghi âm.m4a'): JSONContent => ({
  type: 'file',
  attrs: { src, name, size: 12, format: 'm4a' },
});
const p = (value = ''): JSONContent => ({
  type: 'paragraph',
  ...(value ? { content: [{ type: 'text', text: value }] } : {}),
});

/** One call of the host's, answered as a test says. */
interface Asked {
  recording: RecordingFile;
  signal: AbortSignal;
  answer: (words: unknown) => void;
  fail: (error: unknown) => void;
}

describe('a recording turned into text', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let asked: Asked[];

  const transcribe = (recording: RecordingFile, { signal }: { signal: AbortSignal }) =>
    new Promise<string>((resolve, reject) => {
      asked.push({ recording, signal, answer: (words) => resolve(words as string), fail: reject });
    });
  const host = (over: Partial<EditorHost> = {}): EditorHost => ({ voiceNotes: { transcribe }, ...over });
  const editorOf = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const mount = async (content: JSONContent[], lent = host(), props: Partial<RichEditorProps> = {}) => {
    mounted = mountEditor(element, { host: lent, profile: 'note', defaultValue: { type: 'doc', content }, ...props });
    await until(() => mounted?.handle != null);

    return editorOf();
  };
  const line = (at = 0) => element.querySelectorAll<HTMLElement>('.zre-audio__text')[at];
  const button = (at = 0) => line(at)?.querySelector('button');
  const offers = (at = 0) => line(at)?.hidden === false && button(at)?.textContent === 'Turn into text';
  const said = (at = 0) => line(at)?.querySelector('[role="status"]')?.textContent;
  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const blocks = () => {
    const shown: string[] = [];
    editorOf().state.doc.forEach((node) => shown.push(node.type.name === 'file' ? '[file]' : node.textContent));

    return shown;
  };
  const press = async (at = 0) => {
    const calls = asked.length;
    button(at)?.click();
    await until(() => asked.length > calls);

    return asked[calls] as Asked;
  };

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
    window.HTMLMediaElement.prototype.pause = vi.fn();
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    asked = [];
  });

  afterEach(() => {
    mounted?.destroy();
    document.body.replaceChildren();
  });

  it('is offered under each sound file while the host can and the text takes edits, and nothing is sent before', async () => {
    await mount([voice(), { type: 'file', attrs: { src: 'https://example.com/b.pdf', name: 'b.pdf', format: 'pdf' } }]);
    await until(() => offers());
    expect(element.querySelectorAll('.zre-audio__text')).toHaveLength(1);
    expect(said()).toBe('');
    expect(asked).toEqual([]);

    mounted?.update({ readOnly: true });
    await until(() => line()?.hidden === true);
    mounted?.update({ readOnly: false });
    await until(() => offers());
    // The host takes it back, and lends it again.
    mounted?.update({ host: { voiceNotes: {} } });
    await until(() => line()?.hidden === true);
    mounted?.update({ host: host() });
    await until(() => offers());
  });

  it('puts the words right below it, a paragraph a line, as one step to undo, the caret where it was', async () => {
    const editor = await mount([p('Before'), voice(), p('After')]);
    await until(() => offers());
    editor.commands.setTextSelection(3);
    const { recording, answer } = await press();
    expect(recording).toEqual({ url: URL_A, name: 'Ghi âm.m4a', seconds: null });
    expect([said(), button()?.textContent]).toEqual(['Turning it into text…', 'Cancel']);

    // Written meanwhile, above it: it is found again.
    editor.commands.insertContentAt(0, p('Newer'), { updateSelection: false });
    answer(' Mai họp lúc chín giờ. \r\n\n Nhớ mang báo cáo. ');
    await until(() => notice() === 'The words are below the recording.');
    expect(blocks()).toEqual(['Newer', 'Before', '[file]', 'Mai họp lúc chín giờ.', 'Nhớ mang báo cáo.', 'After']);
    expect(offers()).toBe(true);
    expect(editor.state.selection.from).toBe(3 + 7);

    // Typed on right after them, at once: a step of its own.
    editor.commands.insertContentAt(editor.state.doc.content.size - 'After'.length - 3, '!');
    expect(blocks()).toContain('Nhớ mang báo cáo.!');
    editor.commands.undo();
    expect(blocks()).toContain('Nhớ mang báo cáo.');
    editor.commands.undo();
    expect(blocks()).toEqual(['Newer', 'Before', '[file]', 'After']);
  });

  it('stays with the recording in a list, a quote or a section', async () => {
    const editor = await mount([
      { type: 'bulletList', content: [{ type: 'listItem', content: [p('Item'), voice()] }] },
      p('After'),
    ]);
    await until(() => offers());
    (await press()).answer('Words');
    await until(() => notice() !== '');
    const item = editor.state.doc.firstChild?.firstChild;
    expect(item?.childCount).toBe(3);
    expect(item?.lastChild?.textContent).toBe('Words');
  });

  it('tells the host how long it plays, where its player knows', async () => {
    await mount([voice(URL_A, null)]);
    await until(() => offers());
    Object.defineProperty(element.querySelector('audio'), 'duration', { value: 61.6 });
    const { recording } = await press();

    expect(recording).toEqual({ url: URL_A, name: null, seconds: 62 });
  });

  it('runs once a file, several files at a time, and shows it though the file is drawn anew', async () => {
    const editor = await mount([voice(), voice('https://example.com/b.m4a')]);
    await until(() => offers(1));
    const first = await press();
    const second = await press(1);
    expect(second.recording.url).toBe('https://example.com/b.m4a');

    // A collaborator's change can put the very same block back as another: its view goes and comes.
    editor.view.dispatch(editor.state.tr.replaceWith(0, 1, editor.schema.nodeFromJSON(voice())));
    expect(said()).toBe('Turning it into text…');
    second.answer('B');
    await until(() => offers(1));
    first.answer('A');
    await until(() => offers());
    // An empty line stays under a recording that ends the note.
    expect(blocks()).toEqual(['[file]', 'A', '[file]', 'B', '']);
  });

  it('stops as it is cancelled, and says nothing, whatever the host still answers', async () => {
    await mount([voice()]);
    await until(() => offers());
    const { signal, answer } = await press();
    button()?.click();

    await until(() => offers());
    expect(signal.aborted).toBe(true);
    answer('Too late');
    await pause(30);
    expect(blocks()).toEqual(['[file]']);
    expect(notice()).toBe('');
  });

  it('stops as the editor goes', async () => {
    await mount([voice()]);
    await until(() => offers());
    const { signal, answer } = await press();
    mounted?.destroy();
    mounted = null;

    await until(() => signal.aborted);
    answer('Too late');
    await pause(30);
  });

  it.each([
    ['nobody speaks', (run: Asked) => run.answer(' \n '), 'No words were heard in this recording.'],
    ['the host gives no text at all', (run: Asked) => run.answer(undefined), 'No words were heard in this recording.'],
    [
      'the host says when it limits it',
      (run: Asked) => run.fail(new AiRunError('busy', 'Hôm nay đã đủ.')),
      'Hôm nay đã đủ.',
    ],
    [
      'the host limits it, without a word',
      (run: Asked) => run.fail(new AiRunError('busy')),
      'Too many recordings are being turned into text now. Try again later.',
    ],
    ['it is off', (run: Asked) => run.fail(new AiRunError('off')), "Turning speech into text isn't available."],
    [
      'the service is down, whatever it says',
      (run: Asked) => run.fail(new AiRunError('unavailable', 'upstream 503')),
      "Couldn't turn this recording into text. Try again.",
    ],
    [
      'anything else goes wrong',
      (run: Asked) => run.fail(new Error('secret')),
      "Couldn't turn this recording into text. Try again.",
    ],
  ])('says so when %s, and offers it again', async (_, answer, words) => {
    await mount([voice()]);
    await until(() => offers());
    answer(await press());

    await until(() => notice() === words);
    expect(offers()).toBe(true);
    expect(blocks()).toEqual(['[file]']);
  });

  it('says nothing where the person says no to the host’s own question', async () => {
    await mount([voice()]);
    await until(() => offers());
    (await press()).fail(new DOMException('No', 'AbortError'));
    await until(() => offers());
    await pause(20);

    expect(notice()).toBe('');
  });

  it('adds nothing where the recording is gone by then, or the text takes no edits, and says which', async () => {
    const editor = await mount([p('One'), voice()]);
    await until(() => offers());
    const gone = await press();
    editor.commands.deleteRange({ from: 5, to: 6 });
    gone.answer('Words');
    await until(() => notice() === "The recording isn't here any more, so its words weren't added.");
    expect(blocks()).toEqual(['One']);
    mounted?.destroy();

    await mount([voice()]);
    await until(() => offers());
    const late = await press();
    mounted?.update({ readOnly: true });
    await until(() => !editorOf().isEditable);
    late.answer('Words');
    await until(() => notice() === "This can't be edited right now.");
    expect(blocks()).toEqual(['[file]']);
  });

  it('waits for a word being composed', async () => {
    const editor = await mount([p('One'), voice()]);
    await until(() => offers());
    const run = await press();
    const composing = vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    run.answer('Words');
    await pause(30);
    expect(blocks()).toEqual(['One', '[file]']);

    composing.mockReturnValue(false);
    editor.view.dom.dispatchEvent(new CompositionEvent('compositionend'));
    await until(() => blocks().includes('Words'));
  });

  it('is said in Vietnamese, its button at once as the language changes', async () => {
    let locale = 'en';
    const listeners = new Set<() => void>();
    await mount(
      [voice()],
      host({
        i18n: { locale: () => locale, subscribe: (each) => (listeners.add(each), () => listeners.delete(each)) },
      }),
    );
    await until(() => offers());
    locale = 'vi';
    listeners.forEach((each) => each());
    await until(() => button()?.textContent === 'Chuyển thành chữ');

    (await press()).answer('');
    await until(() => notice() === 'Không nghe thấy lời nào trong bản ghi âm này.');
  });

  it('presses move no focus from the text, and a keyboard reaches the button', async () => {
    const editor = await mount([p('One'), voice()]);
    await until(() => offers());
    editor.commands.focus();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button()?.dispatchEvent(down);

    expect(down.defaultPrevented).toBe(true);
    expect(button()?.tabIndex).toBe(0);
  });
});
