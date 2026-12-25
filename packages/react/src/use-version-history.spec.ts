import { createEnvelope, SCHEMA_VERSION } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import type { JSONContent } from '@tiptap/core';
import { createElement } from 'react';
import { Awareness } from 'y-protocols/awareness';
import { Doc } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import { PROFILE_TOOLS } from './editor/profile-tools.js';
import type { HistorySheet } from './mobile/history-sheet.js';
import type { HistoryProvider } from './models/history-provider.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorProfile } from './models/rich-editor-profile.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { mountEditor } from './mount-editor.js';

/** What the editor last handed the sheet: its restore is called straight from here too. */
const drawn = vi.hoisted(() => ({ props: null as Parameters<typeof HistorySheet>[0] | null }));

vi.mock('./mobile/history-sheet.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./mobile/history-sheet.js')>();

  return {
    ...actual,
    HistorySheet: (props: Parameters<typeof HistorySheet>[0]) => {
      drawn.props = props;

      return createElement(actual.HistorySheet, props);
    },
  };
});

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

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...texts: string[]): JSONContent => ({ type: 'doc', content: texts.map(p) });
const VERSION = doc('Kept words');
const NOT_KEPT = "Couldn't save the current version first, so nothing was restored. Try again.";
const NEWER_LINE =
  'This version was saved by a newer version of the editor. You can look at it and copy its text here, but not restore it.';

/** A promise the spec settles when it says. */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((settle) => (resolve = settle));

  return { promise, resolve };
}

describe('version history, behind More options', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let history: HistoryProvider;
  let checkpoint: ReturnType<typeof vi.fn<NonNullable<HistoryProvider['checkpoint']>>>;
  // The editor's text each time the host was asked to keep the document.
  let kept: (string | null | undefined)[];

  const button = (label: string) => element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  // The sheets open in <body>, outside the editor's element.
  const sheet = <T extends HTMLElement = HTMLElement>(selector: string) => document.body.querySelector<T>(selector);
  const text = () => element.querySelector('.ProseMirror')?.textContent;
  const notice = () => element.querySelector('.zre__notice')?.textContent;
  const status = () => sheet('.zre-history__status')?.textContent;

  const mount = async (props: RichEditorProps = {}) => {
    mounted = mountEditor(element, { defaultValue: doc('Current words'), host: { history }, ...props });
    await until(() => text() === 'Current words');
  };
  /** The entries of More options, by id: none when the dock offers no More options at all. */
  const moreEntries = async (): Promise<string[]> => {
    await until(() => button('Undo') !== null);
    const more = button('More options');
    if (!more) {
      return [];
    }
    more.click();
    await until(() => sheet('.zre-sheet__item') !== null);

    return [...document.body.querySelectorAll<HTMLElement>('.zre-sheet__item')].map(
      (item) => item.dataset['item'] ?? '',
    );
  };
  const openHistory = async () => {
    expect(await moreEntries()).toContain('history');
    sheet('[data-item="history"]')?.click();
    await until(() => sheet('.zre-history__body') !== null);
  };
  const openVersion = async () => {
    await openHistory();
    await until(() => sheet('[data-version="v1"]') !== null);
    sheet('[data-version="v1"]')?.click();
    await until(() => sheet('.zre-history__restore') !== null);
  };
  const restore = async () => {
    sheet('.zre-history__restore')?.click();
    await until(() => notice() === 'Version restored.');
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
    drawn.props = null;
    kept = [];
    checkpoint = vi.fn<NonNullable<HistoryProvider['checkpoint']>>(() => {
      kept.push(text());

      return Promise.resolve();
    });
    history = {
      list: () => Promise.resolve([{ id: 'v1', at: Date.now() - 60_000, author: 'An Nguyễn', reason: 'manual' }]),
      load: () => Promise.resolve(VERSION),
      checkpoint,
    };
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
    document.body.querySelectorAll('.zre-sheet').forEach((left) => left.remove());
  });

  it('is a tool of notes alone', () => {
    const offered = Object.fromEntries(
      Object.entries(PROFILE_TOOLS).map(([profile, tools]) => [profile, tools.history]),
    );

    expect(offered).toEqual({ comment: false, description: false, note: true });
  });

  it.each<[string, RichEditorProfile, boolean, boolean]>([
    ["a note, with the host's versions", 'note', true, true],
    ['a note, when the host keeps none', 'note', false, false],
    ["a comment, with the host's versions", 'comment', true, false],
    ["a description, with the host's versions", 'description', true, false],
  ])('is offered in More options on %s: %s', async (_, profile, withVersions, offered) => {
    await mount({ profile, host: withVersions ? { history } : {} });

    expect((await moreEntries()).includes('history')).toBe(offered);
  });

  it('is offered nowhere in an editor that takes no edits: More options is part of the dock', async () => {
    await mount({ readOnly: true });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(button('More options')).toBeNull();
    expect(sheet('.zre-history__body')).toBeNull();
  });

  it('keeps the document first, then puts the version in as one undo step, which the notice takes back', async () => {
    const onChange = vi.fn<(value: JSONContent) => void>();
    await mount({ onChange });
    await openVersion();
    // Typed just before the restore: within the time that makes changes one undo step.
    mounted?.handle?.insertContent(p('Typed'));
    expect(text()).toBe('Current wordsTyped');

    await restore();
    expect(checkpoint).toHaveBeenCalledExactlyOnceWith({ reason: 'pre-restore' });
    expect(kept).toEqual(['Current wordsTyped']);
    expect(text()).toBe('Kept words');
    expect(onChange.mock.lastCall?.[0]).toMatchObject(VERSION);
    expect(sheet('.zre-history__body')).toBeNull();

    element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo')?.click();
    await until(() => notice() === 'Action undone.');
    expect(text()).toBe('Current wordsTyped');
  });

  it('keeps typing just after the restore out of its undo step, and ends the offer to undo it', async () => {
    await mount();
    await openVersion();

    await restore();
    // With a mouse, the editor has focus back at the top of the version.
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));
    mounted?.handle?.insertContent(p('Before'));
    expect(text()).toBe('BeforeKept words');
    await until(() => notice() === '');

    button('Undo')?.click();
    expect(text()).toBe('Kept words');
    button('Undo')?.click();
    expect(text()).toBe('Current words');
  });

  it.each<[string, () => Promise<void>]>([
    ['fails', () => Promise.reject(new Error('offline'))],
    [
      'throws',
      () => {
        throw new Error('broken');
      },
    ],
  ])('restores nothing when keeping the document first %s, and says so', async (_, keep) => {
    checkpoint.mockImplementation(keep);
    await mount();
    await openVersion();

    sheet('.zre-history__restore')?.click();
    await until(() => status() === NOT_KEPT);
    expect(text()).toBe('Current words');
    expect(notice()).toBe('');
    expect(sheet('.zre-history__restore')?.textContent).toBe('Restore this version');
  });

  it('restores nothing into an editor that stopped taking edits while the document was being kept', async () => {
    const keeping = deferred();
    checkpoint.mockImplementation(() => keeping.promise);
    await mount();
    await openVersion();

    sheet('.zre-history__restore')?.click();
    mounted?.update({ readOnly: true });
    await until(() => sheet('.zre-history__restore') === null);
    keeping.resolve();

    await until(() => status() === "This can't be edited right now.");
    expect(checkpoint).toHaveBeenCalledTimes(1);
    expect(text()).toBe('Current words');
    expect(notice()).toBe('');
  });

  it('restores nothing once the sheet is closed while the document was being kept', async () => {
    const keeping = deferred();
    checkpoint.mockImplementation(() => keeping.promise);
    await mount();
    await openVersion();

    sheet('.zre-history__restore')?.click();
    sheet('.zre-sheet__close')?.click();
    await until(() => sheet('.zre-history__body') === null);
    keeping.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(text()).toBe('Current words');
    expect(notice()).toBe('');
  });

  it('restores without keeping the document first when the host cannot keep one', async () => {
    delete history.checkpoint;
    await mount();
    await openVersion();

    await restore();
    expect(text()).toBe('Kept words');
  });

  it('aborts the request for the list when the sheet closes, and gives the editor focus back', async () => {
    const asked: AbortSignal[] = [];
    history.list = ({ signal }) => {
      asked.push(signal);

      return new Promise(() => undefined);
    };
    await mount();
    await openHistory();
    // Asked for once the sheet is drawn: its code may come in after the press.
    await until(() => asked.length > 0);
    expect(asked.map((signal) => signal.aborted)).toEqual([false]);

    sheet('.zre-sheet__close')?.click();
    await until(() => sheet('.zre-history__body') === null);
    expect(asked.map((signal) => signal.aborted)).toEqual([true]);
    await until(() => document.activeElement === element.querySelector('.ProseMirror'));
  });

  it('hides Save and Restore once the editor takes no edits, and still shows the version', async () => {
    await mount();
    await openVersion();
    expect(sheet('.zre-history__copy')).not.toBeNull();

    mounted?.update({ readOnly: true });
    await until(() => sheet('.zre-history__restore') === null);
    expect(sheet('.zre-history__preview')?.textContent).toBe('Kept words');
    expect(sheet('.zre-history__copy')).not.toBeNull();

    sheet('.zre-sheet__back')?.click();
    await until(() => sheet('[data-version="v1"]') !== null);
    expect(sheet('.zre-history__save')).toBeNull();
  });

  it('gives the More button focus back when the keyboard opened the sheet through it', async () => {
    await mount();
    await until(() => button('More options') !== null);
    button('More options')?.focus();
    button('More options')?.click();
    await until(() => sheet('[data-item="history"]') !== null);
    sheet('[data-item="history"]')?.click();
    await until(() => sheet('.zre-history__body') !== null);
    // The dock waits for the sheet, its More button with it.
    expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(true);

    sheet('.zre-sheet__close')?.click();
    await until(() => document.activeElement === button('More options'));
    expect(element.querySelector<HTMLElement>('.zre-dock')?.inert).toBe(false);
  });

  it("says the sheet's own words in Vietnamese, which come with its code", async () => {
    await mount({ host: { history, i18n: { locale: () => 'vi', subscribe: () => () => undefined } } });
    await until(() => button('Tuỳ chọn khác') !== null);
    button('Tuỳ chọn khác')?.click();
    await until(() => sheet('[data-item="history"]') !== null);
    sheet('[data-item="history"]')?.click();
    await until(() => sheet('[data-version="v1"]') !== null);

    // Its title, in the first load's words; the version's reason, in the chunk's.
    expect(sheet('[role="dialog"]')?.getAttribute('aria-label')).toBe('Lịch sử phiên bản');
    expect(sheet('[data-version="v1"] .zre-history__about')?.textContent).toBe('An Nguyễn · Lưu thủ công');
  });

  describe("opened from the host's own menu (handle.openHistory)", () => {
    let own: HTMLButtonElement;

    beforeEach(() => {
      own = document.body.appendChild(document.createElement('button'));
      own.textContent = 'Versions';
    });

    afterEach(() => {
      own.remove();
    });

    it('opens, and gives the button that opened it focus back once closed', async () => {
      await mount();
      own.focus();

      expect(mounted?.handle?.openHistory()).toBe(true);
      await until(() => sheet('[data-version="v1"]') !== null);
      // Asked again while open: it stays as it is, and still gives focus back to the button.
      expect(mounted?.handle?.openHistory()).toBe(true);

      sheet('.zre-sheet__close')?.click();
      await until(() => sheet('.zre-history__body') === null);
      expect(document.activeElement).toBe(own);
    });

    it('opens in an editor that takes no edits, to look through the versions and copy one', async () => {
      await mount({ readOnly: true });
      own.focus();

      expect(mounted?.handle?.openHistory()).toBe(true);
      await until(() => sheet('[data-version="v1"]') !== null);
      expect(sheet('.zre-history__save')).toBeNull();
      sheet('[data-version="v1"]')?.click();
      await until(() => sheet('.zre-history__copy') !== null);
      expect(sheet('.zre-history__preview')?.textContent).toBe('Kept words');
      expect(sheet('.zre-history__restore')).toBeNull();

      sheet('.zre-sheet__close')?.click();
      await until(() => sheet('.zre-history__body') === null);
      expect(document.activeElement).toBe(own);
      expect(text()).toBe('Current words');
    });

    it.each<[string, RichEditorProps]>([
      ["without the host's versions", { host: {} }],
      ['on a comment', { profile: 'comment' }],
      ['on a description', { profile: 'description' }],
    ])('opens nothing %s, and says so', async (_, props) => {
      await mount(props);

      expect(mounted?.handle?.openHistory()).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(sheet('.zre-history__body')).toBeNull();
    });
  });

  describe('a version saved for a newer schema', () => {
    it("is refused by the restore itself, when it was saved for a newer schema than this build's", async () => {
      // A ceiling above this build's schema: only the version's own stamp says no.
      await mount({ schemaCeiling: () => SCHEMA_VERSION + 1 });
      await openHistory();

      const result = await drawn.props?.onRestore(createEnvelope(VERSION, SCHEMA_VERSION + 1));
      expect(result).toBe('newer');
      expect(checkpoint).not.toHaveBeenCalled();
      expect(text()).toBe('Current words');
      expect(notice()).toBe('');
    });

    it('is refused, with nothing kept for it, once the editor may write less than when the sheet drew', async () => {
      let ceiling = 2;
      history.load = () => Promise.resolve(createEnvelope(VERSION, 2));
      await mount({ schemaCeiling: () => ceiling });
      await openVersion();

      // Someone on an older editor came to the note: the sheet still offers Restore.
      ceiling = 1;
      sheet('.zre-history__restore')?.click();
      await until(() => status() === NEWER_LINE);
      expect(checkpoint).not.toHaveBeenCalled();
      expect(text()).toBe('Current words');
      expect(sheet('.zre-history__restore')).toBeNull();
    });

    it('is refused once the editor may write less by the time the document is kept', async () => {
      let ceiling = 2;
      const keeping = deferred();
      checkpoint.mockImplementation(() => keeping.promise);
      history.load = () => Promise.resolve(createEnvelope(VERSION, 2));
      await mount({ schemaCeiling: () => ceiling });
      await openVersion();

      sheet('.zre-history__restore')?.click();
      ceiling = 1;
      keeping.resolve();
      await until(() => status() === NEWER_LINE);
      expect(checkpoint).toHaveBeenCalledOnce();
      expect(text()).toBe('Current words');
      expect(notice()).toBe('');
    });
  });

  describe('on a live note', () => {
    let ydoc: Doc;
    let awareness: Awareness;

    beforeEach(() => {
      ydoc = new Doc();
      seedYDoc(ydoc, doc('Current words'));
      awareness = new Awareness(ydoc);
    });

    afterEach(() => {
      awareness.destroy();
      ydoc.destroy();
    });

    it("restores for everyone as one undo step of this person's, which the notice takes back", async () => {
      await mount({
        collaboration: collaborationExtensions({
          doc: ydoc,
          field: 'zdoc',
          provider: { awareness },
          user: { id: 'an', name: 'An Nguyễn', color: '#0a7cff' },
        }),
      });
      await openVersion();
      // Typed just before the restore: within Yjs's capture time, which makes changes one undo step.
      mounted?.handle?.insertContent(p('Typed'));
      expect(text()).toBe('Current wordsTyped');

      await restore();
      expect(kept).toEqual(['Current wordsTyped']);
      expect(text()).toBe('Kept words');
      expect(ydoc.getXmlFragment('zdoc').toString()).toContain('Kept words');

      element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo')?.click();
      await until(() => notice() === 'Action undone.');
      expect(text()).toBe('Current wordsTyped');
      expect(ydoc.getXmlFragment('zdoc').toString()).not.toContain('Kept words');
    });
  });
});
