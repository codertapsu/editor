import type { Editor } from '@tiptap/core';

import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** Waits until `done`, as the sheet's code loads and React draws. */
async function until(done: () => boolean): Promise<void> {
  for (let waited = 0; !done(); waited += 10) {
    if (waited > 3000) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** A recorder as a browser has it: what it is asked, and what it is told to do. */
class FakeRecorder extends EventTarget {
  public static made: FakeRecorder[] = [];
  public static types: readonly string[] = ['audio/webm;codecs=opus', 'audio/webm'];
  public static isTypeSupported = (type: string) => FakeRecorder.types.includes(type);
  public state: 'inactive' | 'recording' = 'inactive';
  public readonly mimeType: string;
  /** What it recorded, told as it stops. */
  public sound: string[] = ['one', 'two'];
  /** Says it stopped only once `tell` is called, as one does whose page was put to sleep meanwhile. */
  public asleep = false;

  public constructor(
    public readonly stream: MediaStream,
    public readonly options: MediaRecorderOptions,
  ) {
    super();
    this.mimeType = options.mimeType ?? '';
    FakeRecorder.made.push(this);
  }

  public start(): void {
    this.state = 'recording';
    queueMicrotask(() => this.dispatchEvent(new Event('start')));
  }

  public stop(): void {
    this.state = 'inactive';
    if (!this.asleep) {
      this.tell();
    }
  }

  public tell(): void {
    for (const part of this.sound) {
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob([part]) }));
    }
    this.dispatchEvent(new Event('stop'));
  }
}

class FakeTrack extends EventTarget {
  public stopped = 0;
  public stop(): void {
    this.stopped += 1;
  }
}

describe('voice notes', () => {
  let mounted: MountedEditor | null = null;
  let element: HTMLElement;
  let tracks: FakeTrack[];
  let getUserMedia: ReturnType<typeof vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>>;
  let sent: File[];
  /** Whether the page is out of sight. */
  let hidden: boolean;

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 9, 5), toFake: ['Date'] });
    FakeRecorder.made = [];
    FakeRecorder.types = ['audio/webm;codecs=opus', 'audio/webm'];
    tracks = [];
    sent = [];
    hidden = false;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    getUserMedia = vi.fn(() => {
      const track = new FakeTrack();
      tracks.push(track);

      return Promise.resolve({ getTracks: () => [track] } as unknown as MediaStream);
    });
    vi.stubGlobal('MediaRecorder', FakeRecorder);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    URL.createObjectURL = vi.fn(() => `blob:${sent.length}-${FakeRecorder.made.length}`);
    URL.revokeObjectURL = vi.fn();
    element = document.body.appendChild(document.createElement('div'));
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    document.body.replaceChildren();
    Reflect.deleteProperty(navigator, 'mediaDevices');
    Reflect.deleteProperty(navigator, 'wakeLock');
    Reflect.deleteProperty(document, 'visibilityState');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const tiptap = () => (element.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
  const upload: EditorHost['upload'] = (file) => {
    sent.push(file);

    return Promise.resolve(`https://example.com/${encodeURIComponent(file.name)}`);
  };
  const mount = async (host: EditorHost = {}, props: RichEditorProps = {}) => {
    mounted = mountEditor(element, {
      host: { upload, voiceNotes: {}, ...host },
      profile: 'note',
      defaultValue: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Họp' }] }] },
      ...props,
    });
    await until(() => mounted?.handle != null);
    tiptap().commands.setTextSelection(4);
  };
  /** One a person can press: the dock's wait while a sheet is open. */
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (each) =>
        (each.getAttribute('aria-label') ?? each.textContent) === name &&
        !each.closest<HTMLElement>('.zre-dock')?.inert,
    );
  const entry = () => document.querySelector<HTMLButtonElement>('.zre-sheet__item[data-item="voice"]');
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Voice note"]');
  const said = () => sheet()?.querySelector('[role="status"]')?.textContent;
  const openInsert = async () => {
    await until(() => button('Insert') !== undefined);
    button('Insert')!.click();
    await until(() => document.querySelector('.zre-sheet__item') !== null);
  };
  const record = async () => {
    await openInsert();
    entry()!.click();
    await until(() => said() === 'Recording');
  };
  /** The person goes to another app, or tab, and comes back. */
  const show = (visible: boolean) => {
    hidden = !visible;
    document.dispatchEvent(new Event('visibilitychange'));
  };
  /** A finger's device: a phone, or a tablet. */
  const onPhone = () =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
  const CUT = 'It stopped as you left the app, or the microphone was taken away. What you said is kept.';
  const blocks = () =>
    tiptap()
      .getJSON()
      .content?.map((block) => [block.type, block.attrs?.['name'] ?? null]);

  it('records from "+", lets the person hear it, and puts it in where the caret was, as a file that plays', async () => {
    await mount();
    await record();
    expect(getUserMedia.mock.calls[0]?.[0]).toEqual({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    expect(FakeRecorder.made[0]?.options).toMatchObject({ mimeType: 'audio/webm;codecs=opus' });
    expect(document.activeElement).toBe(button('Stop'));

    button('Stop')!.click();
    await until(() => said()?.startsWith('Recorded') === true);
    // The microphone is let go of at once, before anything is chosen.
    expect(tracks.map((track) => track.stopped)).toEqual([1]);
    expect(sheet()!.querySelector('audio')?.getAttribute('src')).toMatch(/^blob:/);
    expect(document.activeElement).toBe(button('Insert'));

    button('Insert')!.click();
    await until(() => sheet() === null && blocks()?.some(([type]) => type === 'file') === true);
    expect([sent[0]?.name, sent[0]?.type, await sent[0]?.text()]).toEqual([
      'Voice note 2026-12-24 09.05.weba',
      'audio/webm',
      'onetwo',
    ]);
    expect(blocks()?.slice(0, 2)).toEqual([
      ['paragraph', null],
      ['file', 'Voice note 2026-12-24 09.05.weba'],
    ]);
    const player = element.querySelector('.ProseMirror audio');
    expect([player?.getAttribute('preload'), player?.getAttribute('aria-label')]).toEqual([
      'none',
      'Voice note 2026-12-24 09.05.weba',
    ]);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it('puts it in where it was asked for, in the middle of a note that changed meanwhile', async () => {
    const line = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    await mount({}, { defaultValue: { type: 'doc', content: [line('Một'), line('Hai'), line('Ba')] } });
    // The end of the second line, after "Hai".
    tiptap().commands.setTextSelection(9);
    await record();
    tiptap().view.dispatch(tiptap().state.tr.insertText(' và nữa', 4));
    button('Stop')!.click();
    await until(() => said()?.startsWith('Recorded') === true);
    button('Insert')!.click();
    await until(() => blocks()?.some(([type]) => type === 'file') === true);

    const lines = tiptap().state.doc.content.content.map((block) => block.textContent || block.type.name);
    expect(lines).toEqual(['Một và nữa', 'Hai', 'file', 'Ba']);
  });

  it('writes an MP4 where the browser can, and names it by the day in Vietnamese', async () => {
    FakeRecorder.types = ['audio/webm', 'audio/mp4;codecs=mp4a.40.2'];
    await mount({ i18n: { locale: () => 'vi', subscribe: () => () => undefined } });
    await until(() => button('Chèn') !== undefined);
    button('Chèn')!.click();
    await until(() => entry() !== null);
    expect([...entry()!.children].map((part) => part.textContent)).toEqual(['Ghi âm', 'Thu lại lời bạn nói']);
    entry()!.click();
    await until(() => button('Dừng') !== undefined);
    button('Dừng')!.click();
    const apply = () => document.querySelector<HTMLButtonElement>('.zre-voice .zre-link-sheet__apply');
    await until(() => apply() !== null);
    apply()!.click();
    await until(() => sent.length === 1);

    expect([sent[0]?.name, sent[0]?.type]).toEqual(['Ghi âm 24-12-2026 09.05.m4a', 'audio/mp4']);
  });

  it('is offered only with the host’s word, an upload, a microphone to ask for, and a surface that takes files', async () => {
    const offered = async (host: EditorHost, props: RichEditorProps = {}) => {
      await mount(host, props);
      await openInsert();
      const is = entry() !== null;
      mounted?.destroy();
      document.body.replaceChildren(element);

      return is;
    };

    expect(await offered({})).toBe(true);
    expect(await offered({}, { profile: 'comment' })).toBe(true);
    expect(await offered({ voiceNotes: undefined })).toBe(false);
    expect(await offered({ upload: undefined })).toBe(false);
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    expect(await offered({})).toBe(false);
  });

  it('asks the host first, inside the same press, and never opens the microphone where it says no', async () => {
    let answer: (allowed: boolean) => void = () => undefined;
    const allow = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    await mount({ voiceNotes: { allow } });
    await openInsert();
    entry()!.click();
    await until(() => allow.mock.calls.length === 1);
    expect(said()).toBe('Opening the microphone…');
    expect(getUserMedia).not.toHaveBeenCalled();
    // Its keys work from the start, however long the question stays open.
    expect(document.activeElement).toBe(button('Close'));

    answer(false);
    await until(() => said()?.startsWith("The microphone isn't allowed.") === true);
    expect(getUserMedia).not.toHaveBeenCalled();

    // Allowed meanwhile, in the settings: Retry records.
    expect(document.activeElement).toBe(button('Retry'));
    button('Retry')!.click();
    await until(() => allow.mock.calls.length === 2);
    answer(true);
    await until(() => said() === 'Recording');
  });

  it.each([
    ['NotAllowedError', "The microphone isn't allowed.", true],
    ['NotFoundError', 'No microphone was found on this device.', false],
    // What Android says where the phone has not let the app itself use the microphone.
    ['NotReadableError', "Couldn't record. Check in this device's settings that the app may use the microphone", true],
  ])('says why there is no recording: %s', async (name, words, retry) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('No.', name));
    await mount();
    await openInsert();
    entry()!.click();
    await until(() => said()?.startsWith(words) === true);

    expect(button('Retry') !== undefined).toBe(retry);
  });

  it('says that nothing was recorded, rather than put an empty file in', async () => {
    await mount();
    await record();
    FakeRecorder.made[0]!.sound = [];
    button('Stop')!.click();
    await until(() => said()?.startsWith("Couldn't record.") === true);

    expect(sent).toEqual([]);
  });

  it('ends by itself at the longest, and records again', async () => {
    await mount({ voiceNotes: { maxSeconds: 0.05 } });
    await record();
    expect(sheet()?.textContent).toContain('At most 0:00');
    await until(() => said()?.startsWith('Recorded') === true);
    button('Record again')!.click();
    await until(() => said() === 'Recording');
    // The address of the one before is let go of.
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  });

  it.each(['ended', 'mute'])(
    'ends as the microphone is taken away (%s), keeps what was said, and says so',
    async (event) => {
      await mount();
      await record();
      tracks[0]!.dispatchEvent(new Event(event));
      await until(() => said()?.startsWith('Recorded') === true);
      expect(said()).toBe(`Recorded 0:00${CUT}`);
      expect(tracks.map((track) => track.stopped)).toEqual([1]);

      button('Insert')!.click();
      await until(() => sent.length === 1);
      expect(await sent[0]?.text()).toBe('onetwo');
    },
  );

  it('says nothing of the kind of one the person ended, or its longest did', async () => {
    await mount({ voiceNotes: { maxSeconds: 0.05 } });
    await record();
    await until(() => said()?.startsWith('Recorded') === true);
    expect(said()).toBe('Recorded 0:00');
    mounted?.destroy();
    document.body.replaceChildren(element);

    await mount();
    await record();
    const recorder = FakeRecorder.made.at(-1)!;
    recorder.asleep = true;
    button('Stop')!.click();
    // Taken away after that, before the recorder said it stopped.
    tracks.at(-1)!.dispatchEvent(new Event('mute'));
    recorder.tell();
    await until(() => said()?.startsWith('Recorded') === true);
    expect(said()).toBe('Recorded 0:00');
  });

  it('ends on a phone as the app is left, as long as it was then, however late the recorder says so', async () => {
    const real = performance.now.bind(performance);
    let away = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => real() + away);
    onPhone();
    await mount();
    tiptap().commands.focus(4);
    // Out of sight while the phone asks whether the app may record: that is not leaving it.
    show(false);
    await record();
    show(true);
    const recorder = FakeRecorder.made[0]!;
    expect(recorder.state).toBe('recording');

    recorder.asleep = true;
    show(false);
    expect(recorder.state).toBe('inactive');
    away = 65_000;
    show(true);
    recorder.tell();
    await until(() => said()?.startsWith('Recorded') === true);
    expect(said()).toBe(`Recorded 0:00${CUT}`);
    expect(tracks.map((track) => track.stopped)).toEqual([1]);

    // Left again with nothing being recorded: what was is still there.
    show(false);
    show(true);
    expect(said()).toBe(`Recorded 0:00${CUT}`);
  });

  it('goes on on a computer while the page is out of sight', async () => {
    await mount();
    await record();
    show(false);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(FakeRecorder.made[0]?.state).toBe('recording');
    show(true);
    expect(said()).toBe('Recording');
  });

  it('keeps the screen on while it records, and no longer', async () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn((_type: string) => Promise.resolve({ release }));
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    getUserMedia.mockRejectedValueOnce(new DOMException('No.', 'NotAllowedError'));
    await mount();
    await openInsert();
    entry()!.click();
    await until(() => button('Retry') !== undefined);
    expect(request).not.toHaveBeenCalled();

    button('Retry')!.click();
    await until(() => said() === 'Recording');
    expect(request.mock.calls).toEqual([['screen']]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(release).not.toHaveBeenCalled();
    button('Stop')!.click();
    await until(() => release.mock.calls.length === 1);

    // Closed before the browser answered: let go of as it does.
    let answer: (lock: { release: typeof release }) => void = () => undefined;
    request.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    button('Record again')!.click();
    await until(() => said() === 'Recording');
    button('Close')!.click();
    await until(() => sheet() === null);
    expect(release).toHaveBeenCalledTimes(1);
    answer({ release });
    await until(() => release.mock.calls.length === 2);
  });

  it('records all the same where the browser cannot keep the screen on, or will not', async () => {
    const refused = vi.fn(() => Promise.reject(new DOMException('Battery low.', 'NotAllowedError')));
    const broken = vi.fn(() => Promise.reject(new Error('Gone.')));
    for (const wakeLock of [undefined, { request: refused }, { request: () => Promise.resolve({ release: broken }) }]) {
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: wakeLock });
      await mount();
      await record();
      button('Stop')!.click();
      await until(() => said()?.startsWith('Recorded') === true);
      mounted?.destroy();
      document.body.replaceChildren(element);
    }
    expect([refused.mock.calls.length, broken.mock.calls.length]).toEqual([1, 1]);
  });

  it('a press beside the sheet loses nothing; Close and Escape let go of the microphone and put nothing in', async () => {
    await mount();
    await record();
    const backdrop = sheet()!.querySelector<HTMLElement>('.zre-sheet__backdrop')!;
    // Its press moves no focus either: Escape and Tab stay the sheet's.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    backdrop.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    backdrop.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(said()).toBe('Recording');

    button('Close')!.click();
    await until(() => sheet() === null);
    expect(tracks.map((track) => track.stopped)).toEqual([1]);
    expect(FakeRecorder.made[0]?.state).toBe('inactive');
    expect(sent).toEqual([]);

    await record();
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => sheet() === null);
    expect(tracks.map((track) => track.stopped)).toEqual([1, 1]);
    expect(blocks()).toEqual([['paragraph', null]]);
  });

  it('lets go of a microphone that opens after the sheet was closed, or the editor was taken out', async () => {
    const late: ((stream: MediaStream) => void)[] = [];
    getUserMedia.mockImplementation(() => new Promise((resolve) => late.push(resolve)));
    await mount();
    await openInsert();
    entry()!.click();
    await until(() => late.length === 1);
    button('Close')!.click();
    await until(() => sheet() === null);
    const track = new FakeTrack();
    late[0]!({ getTracks: () => [track] } as unknown as MediaStream);
    await until(() => track.stopped === 1);
    expect(FakeRecorder.made).toEqual([]);

    await openInsert();
    entry()!.click();
    await until(() => late.length === 2);
    mounted?.destroy();
    mounted = null;
    const other = new FakeTrack();
    late[1]!({ getTracks: () => [other] } as unknown as MediaStream);
    await until(() => other.stopped === 1);
    expect(FakeRecorder.made).toEqual([]);
  });
});
