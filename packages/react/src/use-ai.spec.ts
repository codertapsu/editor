import * as markdown from '@codertapsu/editor-core/markdown';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Mock } from 'vitest';

import { AiRunError } from './ai-run-error.js';
import type { AiRequest } from './models/ai-request.model.js';
import type { EditorAi } from './models/editor-ai.model.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

// AI help (use-ai.tsx, and its sheet, mobile/ai-sheet.tsx): where it is
// offered, what it sends and when, and what it says when there is no answer.
// What an answer does once it goes in is ai-apply.spec.ts's.

/** Waits on real timers: React schedules its commits, and the sheet's chunk loads. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Time enough for whatever a press set off to have run its course. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

/**
 * Waits while the clock is faked, on what is not: React's scheduler
 * (setImmediate), and the real time it takes (performance.now()).
 */
async function untilFaked(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = performance.now();
  while (!check()) {
    if (performance.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
}

const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...content: (string | JSONContent)[]): JSONContent =>
  content.length > 0
    ? { type: 'paragraph', content: content.map((each) => (typeof each === 'string' ? t(each) : each)) }
    : { type: 'paragraph' };
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const mention = (id: string, label: string): JSONContent => ({ type: 'mention', attrs: { id, label, kind: 'user' } });

const NOTE = doc(p('Ask ', mention('mai', 'Mai Võ'), ' about the venue.'), p('Book the room.'));
const NOTE_MARKDOWN = 'Ask [Mai Võ](user:mai) about the venue.\n\nBook the room.';

/** A run that waits for its abort, and then rejects as a browser's fetch does. */
const untilAborted = (request: AiRequest): Promise<string> =>
  new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
      once: true,
    });
  });

describe('AI help', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let run: Mock<(request: AiRequest) => Promise<string>>;

  const surface = () => element.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror');
  const editor = (): Editor => {
    const found = surface()?.editor;
    if (!found) {
      throw new Error('no editor');
    }

    return found;
  };
  /** The sheet: the only dialog these specs open. */
  const sheet = () => document.body.querySelector<HTMLElement>('[role="dialog"]');
  /** A button of the sheet, by its words or its name. */
  const inSheet = (words: string): HTMLButtonElement | null =>
    Array.from(sheet()?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(
      (each) => each.textContent === words || each.getAttribute('aria-label') === words,
    ) ?? null;
  const alert = () => sheet()?.querySelector('[role="alert"]')?.textContent ?? null;
  const dockAi = () => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Write with AI"]');
  const bubble = () => document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Format selection"]');
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const options = () =>
    Array.from(document.querySelectorAll('[role="listbox"][aria-label="Blocks"] [role="option"]')).map(
      (option) => option.textContent ?? '',
    );
  /** Where `words` start in the document. */
  const at = (words: string): number => {
    let found = -1;
    editor().state.doc.descendants((node, pos) => {
      if (found < 0 && node.isText && node.text?.includes(words)) {
        found = pos + (node.text?.indexOf(words) ?? 0);
      }

      return found < 0;
    });

    return found;
  };
  const select = (words: string) =>
    editor().commands.setTextSelection({ from: at(words), to: at(words) + words.length });

  const lend = (ai: Partial<EditorAi> = {}, more: EditorHost = {}): EditorHost => ({
    ai: { run, ...ai },
    markdown: () => Promise.resolve(markdown),
    ...more,
  });
  const mount = async (props: RichEditorProps = {}) => {
    mounted = mountEditor(element, { defaultValue: NOTE, profile: 'note', host: lend(), ...props });
    await until(() => Boolean(mounted?.handle) && surface() !== null);
  };
  /** AI help's sheet, opened from the toolbar's ✨, once its chunk is in. */
  const open = async (entry: () => HTMLButtonElement | null = dockAi) => {
    await until(() => entry() !== null);
    entry()?.click();
    await until(() => sheet()?.querySelector('.zre-sheet__item') != null);
  };
  /** An action of the sheet, and the run it sends, once it is under way. */
  const choose = async (words: string) => {
    inSheet(words)?.click();
    await settled();
  };

  beforeAll(() => {
    // ProseMirror scrolls the caret into view; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    run = vi.fn(() => Promise.resolve('Done.'));
  });

  afterEach(() => {
    try {
      mounted?.destroy();
      document.body.replaceChildren();
      // jsdom draws its frames (requestAnimationFrame, where the editor takes focus) on setTimeout: a
      // frame asked for while the clock is faked comes only on that clock, and until it comes no
      // other does, for the rest of the file. So the faked timers run out before the clock is real
      // again: once the editor is gone, as until then the keyboard's watch asks for a frame in each.
      if (vi.isFakeTimers()) {
        vi.runAllTimers();
      }
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  describe('offered', () => {
    it.each<[string, EditorHost]>([
      ['without the host’s AI', { markdown: () => Promise.resolve(markdown) }],
      ['without the host’s Markdown', { ai: { run: () => Promise.resolve('') } }],
    ])('nowhere %s: not in the toolbar, over the selection or in "/"', async (_, host) => {
      await mount({ host });
      editor().view.focus();
      select('about the venue');
      await until(() => bubble()?.querySelector('button[aria-label="Bold"]') != null);

      expect(dockAi()).toBeNull();
      expect(bubble()?.querySelector('button[aria-label="Write with AI"]')).toBeNull();
      editor().commands.focus('end');
      editor().commands.insertContent(' /');
      await until(() => options().length > 0);
      expect(options().some((option) => option.includes('Write with AI'))).toBe(false);
    });

    it('in the toolbar, over the selection and last in "/" on a note', async () => {
      await mount();
      editor().view.focus();
      select('about the venue');
      await until(() => bubble()?.querySelector('button[aria-label="Write with AI"]') != null);

      expect(dockAi()).not.toBeNull();
      editor().commands.focus('end');
      editor().commands.insertContent(' /');
      await until(() => options().length > 0);
      expect(options().at(-1)).toContain('Write with AI');
    });

    it("with the sheet's own words in Vietnamese, which come with its code", async () => {
      await mount({ host: lend({}, { i18n: { locale: () => 'vi-VN', subscribe: () => () => undefined } }) });
      await open(() => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Viết cùng AI"]'));

      // Its title, in the first load's words; what it would send, its actions and its hint, in the chunk's.
      expect(sheet()?.getAttribute('aria-label')).toBe('Viết cùng AI');
      expect(sheet()?.textContent).toContain('Toàn bộ văn bản: ');
      expect(inSheet('Viết ngắn hơn')).not.toBeNull();
      expect(sheet()?.textContent).toContain('Chưa có gì được gửi đi cho đến khi bạn chọn một thao tác.');
    });

    it.each<RichEditorProps['profile']>(['comment', 'description'])(
      'in the toolbar of a %s, on every surface',
      async (profile) => {
        await mount({ profile });

        await until(() => dockAi() !== null);
        expect(dockAi()).not.toBeNull();
      },
    );

    it('not in a code block, nor while the editor takes no edits', async () => {
      await mount({ defaultValue: doc(p('Words'), { type: 'codeBlock', content: [t('const a = 1;')] }) });
      await until(() => dockAi() !== null);

      editor().commands.setTextSelection(at('const') + 2);
      await until(() => dockAi() === null);
      editor().commands.setTextSelection(at('Words') + 2);
      await until(() => dockAi() !== null);

      mounted?.update({ readOnly: true });
      await until(() => dockAi() === null);
      editor().view.focus();
      select('Words');
      await settled();
      expect(bubble()?.querySelector('button[aria-label="Write with AI"]') ?? null).toBeNull();
    });
  });

  describe('what it sends', () => {
    it('sends the selection as Markdown, its chip as a link, once an action is chosen', async () => {
      await mount();
      editor().commands.setTextSelection({
        from: at('Ask '),
        to: at(' about the venue.') + ' about the venue.'.length,
      });
      await open();

      expect(sheet()?.getAttribute('aria-label')).toBe('Write with AI');
      expect(sheet()?.textContent).toContain('The selection: 39 / 8,000 characters');
      expect(sheet()?.querySelector('.zre-ai__input')?.textContent).toBe('Ask [Mai Võ](user:mai) about the venue.');
      expect(run).not.toHaveBeenCalled();
      await choose('Make it shorter');
      expect(run).toHaveBeenCalledOnce();
      const [request] = run.mock.calls[0] ?? [];
      expect(request).toEqual({
        action: 'shorter',
        input: 'Ask [Mai Võ](user:mai) about the venue.',
        locale: 'en',
        signal: expect.any(AbortSignal),
      });
      expect(request).not.toHaveProperty('target');
    });

    it('sends the whole text with nothing selected, or from "/"', async () => {
      await mount();
      editor().commands.setTextSelection(at('Book') + 2);
      await open();

      expect(sheet()?.textContent).toContain(`The whole text: ${NOTE_MARKDOWN.length} / 8,000 characters`);
      await choose('Summarise');
      expect(run.mock.calls[0]?.[0]).toMatchObject({ action: 'summarise', input: NOTE_MARKDOWN });

      inSheet('Close')?.click();
      await until(() => sheet() === null);
      editor().commands.focus('end');
      editor().commands.splitBlock();
      editor().commands.insertContent('/ai');
      await until(() => options()[0]?.includes('Write with AI') === true);
      surface()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await until(() => sheet()?.querySelector('.zre-sheet__item') != null);
      // "/ai" is gone, and the whole text is what would be sent.
      expect(editor().getText()).not.toContain('/ai');
      await choose('Fix spelling and grammar');
      expect(run.mock.calls[1]?.[0]).toMatchObject({ action: 'fix', input: NOTE_MARKDOWN });
    });

    it('sends nothing until an action is chosen, and nothing once the sheet closes', async () => {
      await mount();
      await open();
      await settled();
      expect(run).not.toHaveBeenCalled();

      inSheet('Close')?.click();
      await until(() => sheet() === null);
      await settled();
      expect(run).not.toHaveBeenCalled();
    });

    it("refuses an input longer than the host's limit, saying how long it is, and never sends a part of it", async () => {
      await mount({ host: lend({ maxInput: 40 }) });
      await open();

      expect(sheet()?.textContent).toContain(`${NOTE_MARKDOWN.length} / 40 characters`);
      expect(sheet()?.textContent).toContain(
        `This is ${NOTE_MARKDOWN.length} characters long, and AI takes up to 40. Select a part of it, then try again.`,
      );
      expect(inSheet('Make it shorter')?.getAttribute('aria-disabled')).toBe('true');
      await choose('Make it shorter');
      expect(run).not.toHaveBeenCalled();
    });

    it('sends an input as long as the limit whole', async () => {
      await mount({ host: lend({ maxInput: NOTE_MARKDOWN.length }) });
      await open();

      await choose('Make it shorter');
      expect(run.mock.calls[0]?.[0].input).toBe(NOTE_MARKDOWN);
    });

    it.each<[string, JSONContent]>([
      ['an empty note', doc(p(), p())],
      ['a note of spaces and line breaks', doc(p('   '), p(t(' '), { type: 'hardBreak' }, t('  ')))],
    ])('refuses %s, with the actions off, and never runs', async (_, value) => {
      await mount({ defaultValue: value });
      await open();

      expect(sheet()?.textContent).toContain('There is no text to send.');
      expect(inSheet('Summarise')?.getAttribute('aria-disabled')).toBe('true');
      await choose('Summarise');
      expect(run).not.toHaveBeenCalled();
    });

    it('refuses a selection of white space alone', async () => {
      await mount({ defaultValue: doc(p('Words    more words')) });
      editor().commands.setTextSelection({ from: at('    ') + 1, to: at('    ') + 3 });
      await open();

      expect(sheet()?.textContent).toContain('There is no text to send.');
      await choose('Make it clearer');
      expect(run).not.toHaveBeenCalled();
    });

    it("asks Translate's language first, named in the editor's language, and sends it as given", async () => {
      await mount({ host: lend({ targets: ['ja', 'vi'] }) });
      await open();

      await choose('Translate to…');
      expect(run).not.toHaveBeenCalled();
      expect(inSheet('Japanese')).not.toBeNull();
      expect(inSheet('Vietnamese')).not.toBeNull();
      await choose('Japanese');
      expect(run.mock.calls[0]?.[0]).toMatchObject({ action: 'translate', target: 'ja', locale: 'en' });
    });

    it('speaks the editor’s language: Vietnamese, else English', async () => {
      await mount({ host: lend({}, { i18n: { locale: () => 'vi-VN', subscribe: () => () => undefined } }) });
      await open(() => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Viết cùng AI"]'));

      expect(sheet()?.getAttribute('aria-label')).toBe('Viết cùng AI');
      expect(sheet()?.textContent).toContain('8.000 ký tự');
      await choose('Viết ngắn hơn');
      expect(run.mock.calls[0]?.[0].locale).toBe('vi');
    });

    it('says English for any other language', async () => {
      await mount({ host: lend({}, { i18n: { locale: () => 'fr', subscribe: () => () => undefined } }) });
      await open();

      await choose('Make it shorter');
      expect(run.mock.calls[0]?.[0].locale).toBe('en');
    });
  });

  describe('while the answer is on its way', () => {
    it('says so, and Cancel aborts the run and shows nothing of it', async () => {
      run.mockImplementation(untilAborted);
      await mount();
      await open();

      await choose('Make it shorter');
      expect(sheet()?.querySelector('[role="status"]')?.textContent).toBe('Writing…');
      const { signal } = run.mock.calls[0]?.[0] ?? {};
      expect(signal?.aborted).toBe(false);
      inSheet('Cancel')?.click();
      await settled();

      expect(signal?.aborted).toBe(true);
      expect(alert()).toBeNull();
      expect(sheet()?.querySelector('[role="status"]')?.textContent).toBe('');
      expect(inSheet('Make it shorter')).not.toBeNull();
      expect(notice()).toBe('');
    });

    it('drops an answer that comes after Cancel, from a host that went on anyway', async () => {
      let answer: (text: string) => void = () => undefined;
      run.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      await mount();
      await open();

      await choose('Make it shorter');
      inSheet('Cancel')?.click();
      await settled();
      answer('Short.');
      await settled();
      expect(sheet()?.querySelector('.zre-ai__preview')).toBeNull();
      expect(inSheet('Make it shorter')).not.toBeNull();
    });

    it("says it went wrong after the host's own AbortError, as its time limit's is, and Retry sends again", async () => {
      run.mockRejectedValueOnce(new DOMException('The run timed out', 'AbortError')).mockResolvedValue('Short.');
      await mount();
      await open();

      await choose('Make it shorter');
      await until(() => alert() !== null);
      expect(alert()).toBe("AI couldn't answer this time. Try again.");
      expect(sheet()?.textContent).not.toContain('timed out');
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBeNull();
      inSheet('Retry')?.click();
      await until(() => sheet()?.querySelector('.zre-ai__preview') != null);
      expect(run).toHaveBeenCalledTimes(2);
    });

    it.each<[string, () => EditorHost]>([
      ['AI help', () => ({ markdown: () => Promise.resolve(markdown) })],
      ['its Markdown', () => ({ ai: { run } })],
    ])(
      'closes when the host takes %s back, aborting the run, and opens nothing by itself when it comes back',
      async (_, without) => {
        run.mockImplementation(untilAborted);
        await mount();
        await open();
        await choose('Make it shorter');
        const { signal } = run.mock.calls[0]?.[0] ?? {};

        mounted?.update({ host: without() });
        await until(() => sheet() === null);
        // Its run is aborted as the sheet's effects are cleaned up, just after the commit that took it away.
        await until(() => signal?.aborted === true);
        // Edits meanwhile: nothing follows them any more.
        editor().commands.insertContentAt(at('Book'), 'Then ');

        mounted?.update({ host: lend() });
        await until(() => dockAi() !== null);
        await settled();
        expect(sheet()).toBeNull();
        expect(run).toHaveBeenCalledOnce();
        // And it opens again, on the text as it is now.
        await open();
        expect(sheet()?.querySelector('.zre-ai__input')?.textContent).toContain('Then Book the room.');
      },
    );

    it('aborts the run when the sheet closes, and drops an answer that comes after', async () => {
      let answer: (text: string) => void = () => undefined;
      run.mockImplementation(
        (request) =>
          new Promise((resolve) => {
            answer = resolve;
            void request;
          }),
      );
      await mount();
      editor().commands.setTextSelection(at('Book') + 2);
      await open();

      await choose('Make it shorter');
      const { signal } = run.mock.calls[0]?.[0] ?? {};
      inSheet('Close')?.click();
      await until(() => sheet() === null);
      expect(signal?.aborted).toBe(true);
      answer('Short.');
      await settled();
      expect(editor().getText()).toContain('Book the room.');
      expect(notice()).toBe('');
    });
  });

  describe('when there is no answer', () => {
    /** When a busy host's wait ends, as the sheet says it beside a Retry that is off. */
    const waitLine = () => sheet()?.querySelector('[id$="-wait"]')?.textContent ?? null;
    const fail = async (error: unknown) => {
      run.mockRejectedValue(error);
      await mount();
      await open();
      await choose('Make it shorter');
      await until(() => alert() !== null);
    };
    /**
     * A busy host's refusal on a clock the spec sets: on the 22nd of December 2026, at `hour` here,
     * in English or, with `vietnamese`, in Vietnamese.
     */
    const busyAt = async (hour: number, error: AiRunError, vietnamese = false) => {
      run.mockRejectedValueOnce(error);
      if (vietnamese) {
        await mount({ host: lend({}, { i18n: { locale: () => 'vi-VN', subscribe: () => () => undefined } }) });
        await open(() => element.querySelector<HTMLButtonElement>('.zre-dock button[aria-label="Viết cùng AI"]'));
      } else {
        await mount();
        await open();
      }
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(2026, 11, 22, hour) });
      inSheet(vietnamese ? 'Viết ngắn hơn' : 'Make it shorter')?.click();
      await untilFaked(() => alert() !== null);
    };

    it.each<[string, number | undefined, string, string | null]>([
      ['no wait', undefined, 'AI is busy right now. Try again later.', null],
      ['seconds', 30, 'AI is busy right now.', 'You can try again in a moment.'],
      ['minutes', 9 * 60 + 20, 'AI is busy right now.', 'You can try again in 10 minutes.'],
    ])('says a busy host’s wait in its own words: %s', async (_, retryAfterSec, words, when) => {
      await fail(new AiRunError('busy', '', retryAfterSec === undefined ? {} : { retryAfterSec }));

      expect(alert()).toBe(words);
      expect(waitLine()).toBe(when);
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe(retryAfterSec === undefined ? null : 'true');
    });

    it("shows a busy host's own words, and still when it can be used again: a long wait's time of day", async () => {
      await busyAt(10, new AiRunError('busy', 'You have used all of today’s AI help.', { retryAfterSec: 3 * 3600 }));

      const time = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });
      expect(alert()).toBe('You have used all of today’s AI help.');
      expect(waitLine()).toBe(`You can try again at ${time.format(new Date(2026, 11, 22, 13))}.`);
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe('true');
      expect(inSheet('Retry')?.getAttribute('aria-describedby')).toBe(sheet()?.querySelector('[id$="-wait"]')?.id);
    });

    it('names the day too when the wait ends on another', async () => {
      await busyAt(22, new AiRunError('busy', '', { retryAfterSec: 5 * 3600 }));

      const day = new Intl.DateTimeFormat('en', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
      expect(waitLine()).toBe(`You can try again on ${day.format(new Date(2026, 11, 23, 3))}.`);
    });

    it.each<[string, number]>([
      ['a number past any calendar', 1e14],
      ['an endless one', Number.POSITIVE_INFINITY],
    ])('takes a wait of %s as a month, says when it ends, and keeps the editor', async (_, retryAfterSec) => {
      await busyAt(10, new AiRunError('busy', '', { retryAfterSec }));

      const day = new Intl.DateTimeFormat('en', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
      expect(alert()).toBe('AI is busy right now.');
      expect(waitLine()).toBe(`You can try again on ${day.format(new Date(2026, 11, 22 + 31, 10))}.`);
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe('true');
      expect(editor().getText()).toContain('Book the room.');
    });

    it('writes the time of day as the editor’s language does', async () => {
      await busyAt(10, new AiRunError('busy', '', { retryAfterSec: 3 * 3600 }), true);

      const time = new Intl.DateTimeFormat('vi', { hour: 'numeric', minute: '2-digit' });
      expect(alert()).toBe('AI đang bận.');
      expect(waitLine()).toBe(`Bạn có thể thử lại lúc ${time.format(new Date(2026, 11, 22, 13))}.`);
    });

    it('works the wait out again from its end as the page shows again, as a phone stops timers meanwhile', async () => {
      await busyAt(10, new AiRunError('busy', '', { retryAfterSec: 600 }));
      expect(waitLine()).toBe('You can try again in 10 minutes.');

      // Nine and a half minutes in the background, where no timer ran.
      vi.setSystemTime(new Date(2026, 11, 22, 10, 9, 30));
      document.dispatchEvent(new Event('visibilitychange'));
      await untilFaked(() => waitLine() === 'You can try again in a moment.');
      // And as another view shows.
      vi.setSystemTime(new Date(2026, 11, 22, 10, 10, 1));
      inSheet('Back')?.click();
      await untilFaked(() => inSheet('Make it clearer')?.getAttribute('aria-disabled') === null);
      expect(run).toHaveBeenCalledOnce();
    });

    it('keeps Retry off for as long as a busy host asked, on the clock, then sends the same again', async () => {
      run.mockRejectedValueOnce(new AiRunError('busy', '', { retryAfterSec: 120 }));
      await mount();
      await open();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

      inSheet('Make it shorter')?.click();
      await untilFaked(() => alert() !== null);
      expect(alert()).toBe('AI is busy right now.');
      expect(waitLine()).toBe('You can try again in 2 minutes.');
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe('true');
      inSheet('Retry')?.click();
      expect(run).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(119_000);
      await untilFaked(() => true);
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe('true');
      vi.advanceTimersByTime(1_000);
      await untilFaked(() => inSheet('Retry')?.getAttribute('aria-disabled') === null);
      inSheet('Retry')?.click();
      await untilFaked(() => run.mock.calls.length === 2);
      expect(run.mock.calls[1]?.[0]).toMatchObject({ action: 'shorter', input: run.mock.calls[0]?.[0].input });
    });

    it("keeps a busy host's wait after Back: the actions are off with it, and send nothing until it ends", async () => {
      run.mockRejectedValueOnce(new AiRunError('busy', '', { retryAfterSec: 120 }));
      await mount();
      await open();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

      inSheet('Make it shorter')?.click();
      await untilFaked(() => alert() !== null);
      inSheet('Back')?.click();
      await untilFaked(() => inSheet('Make it clearer') !== null);
      expect(inSheet('Make it clearer')?.getAttribute('aria-disabled')).toBe('true');
      expect(sheet()?.textContent).toContain('AI is busy right now. You can try again in 2 minutes.');
      inSheet('Make it clearer')?.click();
      inSheet('Translate to…')?.click();
      await untilFaked(() => true);
      expect(run).toHaveBeenCalledOnce();
      expect(inSheet('Japanese')).toBeNull();

      vi.advanceTimersByTime(120_000);
      await untilFaked(() => inSheet('Make it clearer')?.getAttribute('aria-disabled') === null);
      expect(sheet()?.textContent).toContain('Nothing is sent until you choose an action.');
      inSheet('Make it clearer')?.click();
      await untilFaked(() => run.mock.calls.length === 2);
      expect(run.mock.calls[1]?.[0]).toMatchObject({ action: 'clearer' });
    });

    it('says the service is unavailable, never with its words, and Retry sends the same again', async () => {
      await fail(new AiRunError('unavailable', 'upstream 503 at the model, request id 42'));

      expect(alert()).toBe("AI isn't working right now. Try again.");
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBeNull();
      run.mockResolvedValue('Short.');
      inSheet('Retry')?.click();
      await until(() => sheet()?.querySelector('.zre-ai__preview') != null);
      expect(run).toHaveBeenCalledTimes(2);
      expect(run.mock.calls[1]?.[0]).toMatchObject({ action: 'shorter', input: run.mock.calls[0]?.[0].input });
    });

    it.each<[string, string, string]>([
      ['in its own words', 'AI help is turned off for this workspace.', 'AI help is turned off for this workspace.'],
      ['without them', '', "Writing with AI isn't available here."],
    ])('says it is off %s, with no Retry, which cannot help', async (_, message, words) => {
      await fail(new AiRunError('off', message));

      expect(alert()).toBe(words);
      expect(inSheet('Retry')).toBeNull();
    });

    it('takes all its entries away once the host says it is off, as the sheet closes, until the host lends another', async () => {
      run.mockRejectedValue(new AiRunError('off', 'AI help is turned off for this workspace.'));
      await mount();
      await open();
      await choose('Make it shorter');
      await until(() => alert() !== null);
      // The sheet still says so: nothing of it goes meanwhile.
      expect(alert()).toBe('AI help is turned off for this workspace.');

      inSheet('Close')?.click();
      await until(() => sheet() === null);
      // Focus goes to the text, the toolbar back without its ✨, each of its other buttons a tab stop.
      await until(() => document.activeElement === surface());
      await until(() => element.querySelector('.zre-dock button') !== null);
      expect(dockAi()).toBeNull();
      expect(element.querySelectorAll('.zre-dock button:not([tabindex="-1"])').length).toBeGreaterThan(0);
      select('about the venue');
      await until(() => bubble()?.querySelector('button[aria-label="Bold"]') != null);
      expect(bubble()?.querySelector('button[aria-label="Write with AI"]')).toBeNull();
      editor().commands.focus('end');
      editor().commands.insertContent(' /');
      await until(() => options().length > 0);
      expect(options().some((option) => option.includes('Write with AI'))).toBe(false);

      // Another AI help of the host's brings them back.
      mounted?.update({ host: lend() });
      await until(() => dockAi() !== null);
    });

    it('keeps its entries when a run after the off answers', async () => {
      run.mockRejectedValueOnce(new AiRunError('off', '')).mockResolvedValue('Done.');
      await mount();
      await open();
      await choose('Make it shorter');
      await until(() => alert() !== null);
      inSheet('Back')?.click();
      await until(() => inSheet('Make it clearer') !== null);
      await choose('Make it clearer');
      await until(() => sheet()?.querySelector('.zre-ai__preview') != null);

      inSheet('Close')?.click();
      await until(() => sheet() === null);
      await until(() => dockAi() !== null);
    });

    it.each<[string, unknown]>([
      ['a failed run', new AiRunError('failed', 'Bad request: the input was “Ask Mai Võ about the venue.”')],
      ['any other error', new Error('Request failed: token abc123')],
      ['a rejection that is no error', 'token abc123'],
      ['an error of an unknown kind', Object.assign(new Error('kind of secret'), { name: 'AiRunError', kind: 'odd' })],
      ['an error of a known kind and another name', Object.assign(new Error('kind of secret'), { kind: 'busy' })],
    ])('says it went wrong after %s, never with its words, and offers Retry', async (_, error) => {
      await fail(error);

      expect(alert()).toBe("AI couldn't answer this time. Try again.");
      expect(sheet()?.textContent).not.toMatch(/token|secret|Bad request/);
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBeNull();
    });

    it('knows an AiRunError of another copy of the package by its name and kind, as instanceof does not', async () => {
      // As another copy's class would be: the same name and fields, and none of this one's prototype.
      class OtherAiRunError extends Error {
        constructor(
          readonly kind: string,
          message: string,
          readonly retryAfterSec?: number,
        ) {
          super(message);
          this.name = 'AiRunError';
        }
      }
      const other = new OtherAiRunError('busy', 'You have used all of today’s AI help.', 120);
      expect(other).not.toBeInstanceOf(AiRunError);
      await fail(other);

      expect(alert()).toBe('You have used all of today’s AI help.');
      expect(waitLine()).toBe('You can try again in 2 minutes.');
      expect(inSheet('Retry')?.getAttribute('aria-disabled')).toBe('true');
    });

    it('knows a host’s own AiRunError by its kind, whatever its name', async () => {
      class SwitchedOff extends AiRunError {
        constructor() {
          super('off', 'An administrator turned AI help off.');
          this.name = 'SwitchedOff';
        }
      }
      await fail(new SwitchedOff());

      expect(alert()).toBe('An administrator turned AI help off.');
      expect(inSheet('Retry')).toBeNull();
    });

    it('says it went wrong when the answer is empty', async () => {
      run.mockResolvedValue('  \n ');
      await mount();
      await open();
      await choose('Make it shorter');

      await until(() => alert() !== null);
      expect(alert()).toBe("AI couldn't answer this time. Try again.");
      expect(sheet()?.querySelector('.zre-ai__preview')).toBeNull();
    });

    it('logs nothing of the input or the answer', async () => {
      const logged = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'log')];
      await fail(new Error('Ask Mai Võ about the venue.'));

      for (const spy of logged) {
        expect(spy.mock.calls.flat().join(' ')).not.toContain('venue');
      }
    });
  });
});

describe('AiRunError', () => {
  it('carries its kind, the host’s words and its wait, and is an Error', () => {
    const busy = new AiRunError('busy', 'Back in an hour.', { retryAfterSec: 3600 });

    expect(busy).toBeInstanceOf(Error);
    expect(busy).toMatchObject({ name: 'AiRunError', kind: 'busy', message: 'Back in an hour.', retryAfterSec: 3600 });
    expect(new AiRunError('off')).toMatchObject({ kind: 'off', message: '', retryAfterSec: undefined });
  });
});
