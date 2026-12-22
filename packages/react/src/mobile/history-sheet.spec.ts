import { createEnvelope, SCHEMA_VERSION } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { EditorHostProvider } from '../editor-host.js';
import type { EditorHost } from '../models/editor-host.model.js';
import type { HistoryEntry } from '../models/history-entry.model.js';
import type { HistoryProvider } from '../models/history-provider.model.js';
import { addEditorWords, editorWord, type EditorTranslate, interpolate } from '../rich-editor-i18n.js';

import { HISTORY_VI, HistorySheet, type HistoryRestoreResult } from './history-sheet.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The sheet's Vietnamese comes with its chunk, which use-version-history.ts
// adds as the chunk comes: added here as it would be, the sheet being drawn
// straight from its module.
addEditorWords(HISTORY_VI);

const english: EditorTranslate = (_key, text, params) => (params ? interpolate(text, params) : text);
const vietnamese: EditorTranslate = (key, text, params) => {
  const word = editorWord('vi', key) ?? text;

  return params ? interpolate(word, params) : word;
};
const inLocale = (locale: string): EditorHost => ({ i18n: { locale: () => locale, subscribe: () => () => undefined } });

/** A request the sheet made, answered when the spec says. */
interface Request<T> {
  signal: AbortSignal;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

const p = (text: string): JSONContent => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const VERSION: JSONContent = {
  type: 'doc',
  content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Plan' }] }, p('Old words')],
};
const TODAY = new Date(2026, 11, 21, 15, 0);
/** Steps, a block of schema 2: drawn as steps, or at schema 1 as a numbered list. */
const STEPS: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'steps',
      content: [
        { type: 'step', content: [{ type: 'stepTitle', content: [{ type: 'text', text: 'Draft' }] }, p('Write')] },
      ],
    },
  ],
};
const NEWER_LINE =
  'This version was saved by a newer version of the editor. You can look at it and copy its text here, but not restore it.';

describe('HistorySheet', () => {
  let host: HTMLElement;
  let container: HTMLElement;
  let root: Root;
  let lists: Request<readonly HistoryEntry[]>[];
  let loads: (Request<unknown> & { id: string })[];
  let checkpoint: ReturnType<typeof vi.fn<NonNullable<HistoryProvider['checkpoint']>>>;
  let provider: HistoryProvider;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
    host = document.body.appendChild(document.createElement('div'));
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    lists = [];
    loads = [];
    checkpoint = vi.fn<NonNullable<HistoryProvider['checkpoint']>>(() => Promise.resolve());
    provider = {
      list: ({ signal }) => new Promise((resolve, reject) => lists.push({ signal, resolve, reject })),
      load: (id, { signal }) => new Promise((resolve, reject) => loads.push({ id, signal, resolve, reject })),
      checkpoint,
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    container.remove();
    vi.useRealTimers();
  });

  type Props = Parameters<typeof HistorySheet>[0];
  const render = (props: Partial<Props> = {}, editorHost: EditorHost = inLocale('en-GB')) =>
    act(() =>
      root.render(
        createElement(
          EditorHostProvider,
          { host: editorHost },
          createElement(HistorySheet, {
            open: true,
            provider,
            editable: true,
            allowed: () => 2,
            fullScreen: false,
            container,
            onRestore: () => Promise.resolve<HistoryRestoreResult>('restored'),
            onClose: () => undefined,
            translate: english,
            ...props,
          }),
        ),
      ),
    );
  /** Lets the promises answered so far settle, and React draw what they set. */
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const answer = async <T>(request: Request<T> | undefined, value: T) => {
    request?.resolve(value);
    await settle();
  };
  const fail = async <T>(request: Request<T> | undefined) => {
    request?.reject(new Error('offline'));
    await settle();
  };
  const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
    container.querySelector<T>(selector);
  const press = (selector: string) => act(() => find(selector)?.click());
  const status = () => find('.zre-history__status')?.textContent;
  /** The list as it reads: each day's heading, and each of its rows' time and what it says. */
  const listed = () =>
    [...container.querySelectorAll('.zre-history__day')].map((day) => ({
      day: day.querySelector('.zre-history__date')?.textContent ?? null,
      rows: [...day.querySelectorAll('.zre-history__row')].map((row) => [
        row.querySelector('.zre-history__time')?.textContent,
        row.querySelector('.zre-history__about')?.textContent ?? '',
      ]),
    }));
  /** Types into the field as a person would: React hears the input event. */
  const type = (input: HTMLInputElement | null, value: string) =>
    act(() => {
      if (input) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  /** Opens the list, answered with `entries`, and picks the version `id`, answered with `value`. */
  const pick = async (id: string, value: unknown = VERSION, entries?: HistoryEntry[]) => {
    await answer(lists.at(-1), entries ?? [{ id, at: new Date(2026, 11, 21, 14, 30).toISOString(), reason: 'manual' }]);
    await press(`[data-version="${id}"]`);
    await answer(loads.at(-1), value);
  };

  it('draws nothing while closed, and asks for nothing', () => {
    render({ open: false });

    expect(container.childElementCount).toBe(0);
    expect(lists).toHaveLength(0);
  });

  it('lists the versions by day, newest first, each with its time, who kept it and why', async () => {
    render();
    expect(find('[role="dialog"]')?.getAttribute('aria-label')).toBe('Version history');
    expect(find('.zre-sheet')?.classList.contains('zre-sheet--large')).toBe(true);

    await answer(lists[0], [
      {
        id: 'v6',
        at: new Date(2026, 11, 21, 14, 30).toISOString(),
        author: 'An Nguyễn',
        reason: 'manual',
        name: '  Before the trip  ',
      },
      { id: 'v5', at: new Date(2026, 11, 21, 10, 5).getTime(), reason: 'automatic' },
      { id: 'v4', at: new Date(2026, 11, 20, 18, 0).toISOString(), author: 'Bình Trần', reason: 'pre-restore' },
      { id: 'v3', at: new Date(2026, 11, 14, 11, 0).toISOString(), author: 'Chi Lê', reason: 'other' },
      { id: 'v2', at: new Date(2025, 10, 3, 12, 0).toISOString(), reason: 'created' },
      { id: 'v1', at: 'whenever', reason: 'manual', name: '   ' },
    ]);

    const days = listed();
    expect(days.map((day) => day.rows)).toEqual([
      [
        ['14:30', 'An Nguyễn · Before the trip'],
        ['10:05', 'Saved automatically'],
      ],
      [['18:00', 'Bình Trần · Before a restore']],
      [['11:00', 'Chi Lê']],
      [['12:00', 'Created']],
      [['No date', 'Saved by hand']],
    ]);
    expect(days.map((day) => day.day).slice(0, 2)).toEqual(['Today', 'Yesterday']);
    // This year's date with its weekday, an earlier year's with its year.
    expect(days[2]?.day).toMatch(/^(?=.*Monday)(?=.*14)(?=.*December)(?!.*2026)/);
    expect(days[3]?.day).toMatch(/^(?=.*3)(?=.*November)(?=.*2025)(?!.*day)/);
    // Versions with no date come last, under no heading.
    expect(days[4]?.day).toBeNull();
    // Each version is a button, of its own.
    expect(
      [...container.querySelectorAll('button[data-version]')].map((row) => row.getAttribute('data-version')),
    ).toEqual(['v6', 'v5', 'v4', 'v3', 'v2', 'v1']);
  });

  it("says it in the reader's language, with dates written the reader's way", async () => {
    render({ translate: vietnamese }, inLocale('vi-VN'));
    expect(find('[role="dialog"]')?.getAttribute('aria-label')).toBe('Lịch sử phiên bản');

    await answer(lists[0], [
      { id: 'v3', at: new Date(2026, 11, 21, 14, 30).toISOString(), author: 'An Nguyễn', reason: 'manual' },
      { id: 'v2', at: new Date(2026, 11, 20, 18, 0).toISOString(), reason: 'automatic' },
      { id: 'v1', at: new Date(2026, 11, 14, 11, 0).toISOString(), reason: 'pre-restore' },
    ]);

    const days = listed();
    expect(days.map((day) => day.rows)).toEqual([
      [['14:30', 'An Nguyễn · Lưu thủ công']],
      [['18:00', 'Tự động lưu']],
      [['11:00', 'Trước khi khôi phục']],
    ]);
    expect(days.map((day) => day.day).slice(0, 2)).toEqual(['Hôm nay', 'Hôm qua']);
    expect(days[2]?.day).toMatch(/^(?=.*Thứ Hai)(?=.*14)(?=.*12)/);

    await press('[data-version="v3"]');
    expect(find('.zre-history__heading')?.textContent).toBe('Hôm nay lúc 14:30');
    expect(find('.zre-history__message')?.textContent).toBe('Đang tải phiên bản này…');
  });

  it('says so while the list loads, when it fails, with Try again, and when there are no versions', async () => {
    render();
    expect(find('.zre-history__message')?.textContent).toBe('Loading versions…');
    expect(find('.zre-history__body')?.getAttribute('aria-busy')).toBe('true');

    await fail(lists[0]);
    expect(find('[role="alert"]')?.textContent).toBe("Couldn't load the versions.");
    expect(find('.zre-history__body')?.hasAttribute('aria-busy')).toBe(false);

    await press('.zre-history__retry');
    expect(lists).toHaveLength(2);
    expect(find('.zre-history__message')?.textContent).toBe('Loading versions…');

    await answer(lists[1], []);
    expect(find('.zre-history__message')?.textContent).toBe('No versions yet.');
    expect(find('[role="alert"]')).toBeNull();
  });

  it('reads a provider that throws as a failed request', async () => {
    provider.list = () => {
      throw new Error('broken');
    };
    render();
    await settle();

    expect(find('[role="alert"]')?.textContent).toBe("Couldn't load the versions.");
  });

  it('aborts the list when the sheet closes, and drops what comes after', async () => {
    render();
    expect(lists).toHaveLength(1);
    expect(lists[0]?.signal.aborted).toBe(false);

    render({ open: false });
    expect(lists[0]?.signal.aborted).toBe(true);

    render();
    expect(lists).toHaveLength(2);
    // The first request answers late: it is not the list now open.
    await answer(lists[0], [{ id: 'late', at: TODAY.getTime() }]);
    expect(find('[data-version="late"]')).toBeNull();
    expect(find('.zre-history__message')?.textContent).toBe('Loading versions…');
  });

  it("aborts a version's request when Back leaves it, and gives its row focus back", async () => {
    render();
    await answer(lists[0], [
      { id: 'v2', at: TODAY.getTime() },
      { id: 'v1', at: TODAY.getTime() - 60_000 },
    ]);
    await press('[data-version="v1"]');
    expect(loads.map((load) => load.id)).toEqual(['v1']);
    expect(find('.zre-sheet__back')).not.toBeNull();

    await press('.zre-sheet__back');
    expect(loads[0]?.signal.aborted).toBe(true);
    expect(document.activeElement).toBe(find('[data-version="v1"]'));
    expect(find('.zre-sheet__back')).toBeNull();
  });

  it('shows the version read-only, as the read view draws it, and what the host wrote only as text', async () => {
    render();
    const entries = [{ id: 'v1', at: TODAY.getTime(), author: '<b>An</b>', name: '<i>Plan</i>' }];
    await answer(lists[0], entries);
    // In the list, the row says it as text.
    expect(listed()).toEqual([{ day: 'Today', rows: [['15:00', '<b>An</b> · <i>Plan</i>']] }]);
    expect(container.querySelector('b, i')).toBeNull();

    await pick(
      'v1',
      { type: 'doc', content: [...(VERSION.content ?? []), p('<img src=x onerror=alert(1)>')] },
      entries,
    );

    const preview = find('.zre-history__preview');
    expect(preview?.classList.contains('zdoc-view')).toBe(true);
    expect(preview?.querySelector('h2')?.textContent).toBe('Plan');
    expect(preview?.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(find('.zre-history__body .zre-history__about')?.textContent).toBe('<b>An</b> · <i>Plan</i>');
    expect(container.querySelector('img, b, i, [onerror]')).toBeNull();
    expect(preview?.closest('[contenteditable]')).toBeNull();
    expect(find('.zre-history__heading')?.textContent).toBe('Today at 15:00');
  });

  it('reads any stored value, HTML too, and draws only what the renderer writes', async () => {
    render();
    await pick('v1', '<p>Kept <strong>words</strong></p><img src=x onerror=alert(1)><script>alert(2)</script>');

    const preview = find('.zre-history__preview');
    expect(preview?.querySelector('strong')?.textContent).toBe('words');
    expect(container.querySelector('[onerror], script')).toBeNull();
  });

  it('says so when the version cannot be loaded, and Try again asks again', async () => {
    render();
    await answer(lists[0], [{ id: 'v1', at: TODAY.getTime() }]);
    await press('[data-version="v1"]');
    expect(find('.zre-history__message')?.textContent).toBe('Loading this version…');
    expect(find('.zre-history__restore')).toBeNull();

    await fail(loads[0]);
    expect(find('[role="alert"]')?.textContent).toBe("Couldn't load this version.");

    await press('.zre-history__retry');
    await answer(loads[1], VERSION);
    expect(loads.map((load) => load.id)).toEqual(['v1', 'v1']);
    expect(find('.zre-history__preview h2')?.textContent).toBe('Plan');
  });

  it("hands the version's stored value over to restore it, and says why nothing was restored", async () => {
    const stored = { format: 'zdoc', doc: VERSION };
    const onRestore = vi.fn<Props['onRestore']>();
    render({ onRestore });
    await pick('v1', stored);

    const tries: [HistoryRestoreResult, string][] = [
      ['not-kept', "Couldn't save the current version first, so nothing was restored. Try again."],
      ['not-editable', "This can't be edited right now."],
      ['failed', "Couldn't restore this version."],
    ];
    for (const [result, said] of tries) {
      let settleRestore: (result: HistoryRestoreResult) => void = () => undefined;
      onRestore.mockImplementationOnce(() => new Promise((resolve) => (settleRestore = resolve)));
      await press('.zre-history__restore');
      expect(find('.zre-history__restore')?.textContent).toBe('Restoring…');
      // Once under way, another press does nothing.
      await press('.zre-history__restore');

      await act(async () => settleRestore(result));
      expect(status()).toBe(said);
      expect(find('.zre-history__restore')?.textContent).toBe('Restore this version');
    }
    expect(onRestore).toHaveBeenCalledTimes(3);
    expect(onRestore.mock.calls.every(([value]) => value === stored)).toBe(true);
  });

  describe('a version saved for a newer schema', () => {
    it('is shown as this build reads it, with Copy, and no Restore: a line says why', async () => {
      // A host whose ceiling is above this build's schema: only the version's own stamp says no.
      render({ allowed: () => SCHEMA_VERSION + 1 });
      await pick('v1', createEnvelope(VERSION, SCHEMA_VERSION + 1));

      expect(find('.zre-history__preview h2')?.textContent).toBe('Plan');
      expect(find('.zre-history__newer')?.textContent).toBe(NEWER_LINE);
      expect(find('.zre-history__copy')).not.toBeNull();
      expect(find('.zre-history__restore')).toBeNull();
    });

    it('is not restored when it needs more than the editor may write now, and is drawn as it was saved', async () => {
      render({ allowed: () => 1 });
      await pick('v1', createEnvelope(STEPS, 2));

      expect(find('.zre-history__newer')?.textContent).toBe(NEWER_LINE);
      expect(find('.zre-history__restore')).toBeNull();
      expect(find('.zre-history__preview .zdoc-steps')).not.toBeNull();
    });

    it('says why in Vietnamese too', async () => {
      render({ translate: vietnamese }, inLocale('vi'));
      await pick('v1', createEnvelope(VERSION, SCHEMA_VERSION + 1));

      expect(find('.zre-history__newer')?.textContent).toBe(
        'Phiên bản này được lưu bằng trình soạn thảo mới hơn. Bạn có thể xem và sao chép văn bản ở đây, nhưng không khôi phục được.',
      );
    });

    it('says why when the editor refuses it, once the editor may write less, and gives Copy focus', async () => {
      let ceiling = 2;
      let refuse: (result: HistoryRestoreResult) => void = () => undefined;
      const onRestore = vi.fn<Props['onRestore']>(() => new Promise((resolve) => (refuse = resolve)));
      render({ allowed: () => ceiling, onRestore });
      await pick('v1', createEnvelope(STEPS, 2));
      expect(find('.zre-history__newer')).toBeNull();

      // Someone on an older editor came to the note: the sheet has not drawn since.
      ceiling = 1;
      act(() => find('.zre-history__restore')?.focus());
      await press('.zre-history__restore');
      await act(async () => refuse('newer'));

      expect(onRestore).toHaveBeenCalledOnce();
      expect(status()).toBe(NEWER_LINE);
      expect(find('.zre-history__restore')).toBeNull();
      expect(find('.zre-history__newer')?.textContent).toBe(NEWER_LINE);
      expect(document.activeElement).toBe(find('.zre-history__copy'));
    });
  });

  it('offers Restore for a version the editor may write, drawn as a restore would put it in', async () => {
    render({ allowed: () => 2 });
    await pick('v1', createEnvelope(STEPS, 2));
    expect(find('.zre-history__restore')).not.toBeNull();
    expect(find('.zre-history__newer')).toBeNull();
    expect(find('.zre-history__preview .zdoc-steps')).not.toBeNull();

    // A value that says no schema is lowered to the one the editor may write.
    await press('.zre-sheet__back');
    render({ allowed: () => 1 });
    await press('[data-version="v1"]');
    await answer(loads.at(-1), STEPS);
    expect(find('.zre-history__restore')).not.toBeNull();
    expect(find('.zre-history__newer')).toBeNull();
    expect(find('.zre-history__preview .zdoc-steps')).toBeNull();
    expect(find('.zre-history__preview ol strong')?.textContent).toBe('Draft');
  });

  it('reads a restore that rejects as one that failed', async () => {
    render({ onRestore: () => Promise.reject(new Error('broken')) });
    await pick('v1');

    await press('.zre-history__restore');
    await settle();
    expect(status()).toBe("Couldn't restore this version.");
  });

  it('saves the version by hand under the name given, trimmed, then lists the versions again', async () => {
    let saved: () => void = () => undefined;
    checkpoint.mockImplementationOnce(() => new Promise<void>((resolve) => (saved = resolve)));
    render();
    await answer(lists[0], []);

    await press('.zre-history__save');
    const field = find<HTMLInputElement>('.zre-history__form input');
    expect(document.activeElement).toBe(field);
    expect(field?.maxLength).toBe(80);
    expect(find('.zre-sheet__back')).not.toBeNull();

    await type(field, '  Before the trip  ');
    await press('.zre-link-sheet__apply');
    expect(checkpoint).toHaveBeenCalledExactlyOnceWith({ name: 'Before the trip', reason: 'manual' });
    expect(find('.zre-link-sheet__apply')?.textContent).toBe('Saving…');
    // Once under way, another press does nothing.
    await press('.zre-link-sheet__apply');
    expect(checkpoint).toHaveBeenCalledTimes(1);

    saved();
    await settle();
    expect(find('.zre-history__form')).toBeNull();
    expect(lists).toHaveLength(2);
    expect(status()).toBe('Version saved.');
  });

  it('saves the version with no name when none is given, and never more than 80 characters of one', async () => {
    render();
    await answer(lists[0], []);

    await press('.zre-history__save');
    await type(find<HTMLInputElement>('.zre-history__form input'), '   ');
    await press('.zre-link-sheet__apply');
    await settle();
    expect(checkpoint).toHaveBeenCalledTimes(1);
    expect(checkpoint.mock.lastCall?.[0]).toEqual({ name: undefined, reason: 'manual' });
    expect(checkpoint.mock.lastCall?.[0].name).toBeUndefined();

    await press('.zre-history__save');
    await type(find<HTMLInputElement>('.zre-history__form input'), `${'a'.repeat(79)}éé`);
    await press('.zre-link-sheet__apply');
    await settle();
    expect(checkpoint.mock.lastCall?.[0].name).toBe(`${'a'.repeat(79)}é`);
  });

  it('keeps the form when the version cannot be saved, and says so', async () => {
    checkpoint.mockRejectedValueOnce(new Error('offline'));
    render();
    await answer(lists[0], []);

    await press('.zre-history__save');
    await type(find<HTMLInputElement>('.zre-history__form input'), 'Draft');
    await press('.zre-link-sheet__apply');
    await settle();

    expect(status()).toBe("Couldn't save this version. Try again.");
    expect(find<HTMLInputElement>('.zre-history__form input')?.value).toBe('Draft');
    expect(lists).toHaveLength(1);
  });

  it('offers neither Save nor Restore in an editor that takes no edits, and still shows each version', async () => {
    render({ editable: false });
    expect(find('.zre-history__save')).toBeNull();

    await pick('v1');
    expect(find('.zre-history__preview h2')?.textContent).toBe('Plan');
    expect(find('.zre-history__copy')).not.toBeNull();
    expect(find('.zre-history__restore')).toBeNull();
  });

  it('leaves the form when the editor stops taking edits', async () => {
    render();
    await answer(lists[0], []);
    await press('.zre-history__save');
    expect(find('.zre-history__form')).not.toBeNull();

    render({ editable: false });
    expect(find('.zre-history__form')).toBeNull();
    expect(find('.zre-history__save')).toBeNull();
  });

  it('offers no Save when the host cannot keep a version, and still offers Restore', async () => {
    delete provider.checkpoint;
    render();
    expect(find('.zre-history__save')).toBeNull();

    await pick('v1');
    expect(find('.zre-history__restore')).not.toBeNull();
  });

  describe('Copy text', () => {
    let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;

    beforeEach(() => {
      writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    });

    afterEach(() => {
      Reflect.deleteProperty(navigator, 'clipboard');
    });

    it("puts the version's text on the clipboard, inside the tap", async () => {
      render();
      await pick('v1');

      await press('.zre-history__copy');
      expect(writeText).toHaveBeenCalledExactlyOnceWith('Plan\nOld words');
      await settle();
      expect(status()).toBe('Text copied.');
    });

    it('says so when the clipboard refuses', async () => {
      writeText.mockRejectedValueOnce(new Error('denied'));
      render();
      await pick('v1');

      await press('.zre-history__copy');
      await settle();
      expect(status()).toBe("Couldn't copy the text. Select it and copy it yourself.");
    });
  });
});
