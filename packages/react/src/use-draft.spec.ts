import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import { act, createElement, type Dispatch, type SetStateAction } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Awareness } from 'y-protocols/awareness';
import { Doc } from 'yjs';

import { collaborationExtensions } from './editor/collaboration.js';
import { readDraft, writeDraft } from './editor/drafts.js';
import type { DraftOffer } from './models/draft-offer.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorStorage } from './models/editor-storage.model.js';
import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';
import type { EditorTranslate } from './rich-editor-i18n.js';
import { DRAFT_SAVE_DELAY_MS, DRAFT_SAVE_WITHIN_MS, useDraft } from './use-draft.js';

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const doc = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const textOf = (node: JSONContent | undefined): string =>
  (node?.content ?? []).map((child) => (child.text ?? '') + textOf(child)).join('');

describe('drafts in the editor', () => {
  let element: HTMLElement;
  let mounted: MountedEditor | null;
  let items: Map<string, string>;
  let storage: EditorStorage;

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
    mounted = null;
    items = new Map();
    storage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
      removeItem: (key) => {
        items.delete(key);
      },
    };
  });

  afterEach(() => {
    mounted?.destroy();
    element.remove();
  });

  const notice = () => element.querySelector('.zre__notice')?.textContent ?? '';
  const offerBar = () => element.querySelector('.zre-draft-offer');
  const offerButton = (name: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('.zre-draft-offer button')].find(
      (each) => each.textContent === name,
    ) ?? null;
  const undoButton = () => element.querySelector<HTMLButtonElement>('button[aria-label="Undo"]');
  const button = () => element.querySelector<HTMLButtonElement>('.zre__notices .zre-undo');
  const content = () => element.querySelector('.ProseMirror')?.textContent ?? '';
  const kept = (key: string) => readDraft(storage, key, Date.now());
  const keep = (key: string, text: string) => writeDraft(storage, key, doc(text), { now: Date.now(), ttlDays: 7 });
  const built = async () => {
    await until(() => mounted?.handle != null);

    return mounted!.handle!;
  };

  it('takes a draft back into an empty editor, and lets it be discarded', async () => {
    keep('reply', 'Chưa gửi');
    const onChange = vi.fn();
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'reply' }, profile: 'comment', onChange });
    await until(() => notice() === 'Draft restored.');

    expect(content()).toBe('Chưa gửi');
    expect(textOf(onChange.mock.lastCall?.[0] as JSONContent)).toBe('Chưa gửi');
    expect(button()?.textContent).toBe('Discard');

    button()!.click();
    await until(() => notice() === 'Draft discarded.');

    expect(content()).toBe('');
    expect(kept('reply')).toBeNull();
    await pause(DRAFT_SAVE_DELAY_MS + 100);
    expect(kept('reply')).toBeNull();
  });

  it('lets Undo bring back a discarded draft', async () => {
    keep('undone', 'Chưa gửi');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'undone' }, profile: 'comment' });
    await until(() => notice() === 'Draft restored.');

    button()!.click();
    await until(() => notice() === 'Draft discarded.');
    expect(content()).toBe('');

    await until(() => undoButton() !== null && !undoButton()!.hasAttribute('aria-disabled'));
    undoButton()!.click();
    await until(() => content() === 'Chưa gửi');
    // "Draft discarded." is no longer so.
    await until(() => notice() === '');
  });

  it('ends its offer with the next change, which Discard would take too', async () => {
    keep('typed', 'Chưa gửi');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'typed' } });
    await until(() => notice() === 'Draft restored.');
    const handle = await built();

    handle.insertContent('Thêm');
    await until(() => notice() === '');

    expect(button()).toBeNull();
    expect(content()).toContain('Chưa gửi');
    expect(content()).toContain('Thêm');
  });

  it('withdraws its offer when the draft is let go of', async () => {
    keep('sent', 'Đã gửi');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'sent' } });
    await until(() => notice() === 'Draft restored.');
    const handle = await built();

    handle.clearDraft();
    await until(() => notice() === '');

    expect(kept('sent')).toBeNull();
    expect(content()).toBe('Đã gửi');
  });

  it('offers a draft beside other words, and restores it when asked', async () => {
    keep('description', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'description' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);

    expect(offerBar()?.textContent).toContain('You have an unsaved draft.');
    expect(content()).toBe('Đã lưu');
    // Above the text, out of the notices under it, which others take over;
    // the textbox says it as its description.
    expect(notice()).toBe('');
    const describedBy = element.querySelector('.ProseMirror')?.getAttribute('aria-describedby');
    expect(describedBy && document.getElementById(describedBy)?.textContent).toBe('You have an unsaved draft.');

    offerButton('Restore')!.click();
    await until(() => content() === 'Bản nháp');
    await until(() => offerBar() === null);
    expect(notice()).toBe('Draft restored.');
    expect(element.querySelector('.ProseMirror')?.hasAttribute('aria-describedby')).toBe(false);
  });

  it('keeps its offer while the person types, and a late Restore can be undone', async () => {
    keep('late', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'late' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    handle.insertContent('Mới');
    // What is typed is saved as ever; the draft offered is still at hand.
    await until(() => textOf(kept('late')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    expect(offerBar()).not.toBeNull();

    offerButton('Restore')!.click();
    await until(() => content() === 'Bản nháp');
    await until(() => undoButton() !== null && !undoButton()!.hasAttribute('aria-disabled'));
    undoButton()!.click();
    await until(() => content().includes('Mới'));
  });

  it('lets an offered draft go on Discard, when nothing was typed since', async () => {
    keep('dropped', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'dropped' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);

    offerButton('Discard')!.click();
    await until(() => offerBar() === null);

    expect(kept('dropped')).toBeNull();
    expect(content()).toBe('Đã lưu');
    await until(() => notice() === 'Draft discarded.');
  });

  it('keeps what was typed as the draft when the offered one is discarded', async () => {
    keep('typed-then', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'typed-then' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    handle.insertContent('Mới');
    await until(() => textOf(kept('typed-then')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    offerButton('Discard')!.click();
    await until(() => offerBar() === null);

    expect(textOf(kept('typed-then')?.doc)).toContain('Mới');
  });

  it('brings a discarded offer back with Undo, and its draft with it', async () => {
    keep('slip', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'slip' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);

    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');
    expect(kept('slip')).toBeNull();
    expect(button()?.textContent).toBe('Undo');

    button()!.click();
    await until(() => offerBar() !== null);
    expect(notice()).toBe('');
    expect(textOf(kept('slip')?.doc)).toBe('Bản nháp');

    offerButton('Restore')!.click();
    await until(() => content() === 'Bản nháp');
  });

  it('ends the Undo of a discarded offer with the next change, keeping what is typed', async () => {
    keep('slip-typed', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'slip-typed' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');
    handle.insertContent('Mới');
    await until(() => notice() === '');

    await until(() => textOf(kept('slip-typed')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    expect(offerBar()).toBeNull();
  });

  it('offers a discarded draft again on Undo, never over what was typed before the Discard', async () => {
    keep('typed-slip', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'typed-slip' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    handle.insertContent('Mới');
    await until(() => textOf(kept('typed-slip')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');

    button()!.click();
    await until(() => offerBar() !== null);
    expect(textOf(kept('typed-slip')?.doc)).toContain('Mới');

    offerButton('Restore')!.click();
    await until(() => content() === 'Bản nháp');
  });

  it('keeps what was typed through Discard, Undo and Discard again', async () => {
    keep('twice', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'twice' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    handle.insertContent('Mới');
    await until(() => textOf(kept('twice')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');
    button()!.click();
    await until(() => offerBar() !== null);

    // Discarded again, the words typed are still the draft kept, as the editor holds them.
    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');
    expect(textOf(kept('twice')?.doc)).toContain('Mới');

    // And this Discard's Undo writes nothing over them either.
    button()!.click();
    await until(() => offerBar() !== null);
    expect(textOf(kept('twice')?.doc)).toContain('Mới');
    expect(content()).toContain('Mới');
  });

  it('ends the Undo of a discarded offer when the draft is let go of', async () => {
    keep('slip-sent', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'slip-sent' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    offerButton('Discard')!.click();
    await until(() => notice() === 'Draft discarded.');
    handle.clearDraft();
    await until(() => notice() === '');

    expect(kept('slip-sent')).toBeNull();
    expect(offerBar()).toBeNull();
  });

  it('keeps a draft nobody answered, and its offer, when other words are sent', async () => {
    keep('unanswered', 'Bản nháp');
    const props = { host: { storage }, draft: { key: 'unanswered' }, defaultValue: '<p>Đã lưu</p>' };
    mounted = mountEditor(element, props);
    await until(() => offerBar() !== null);
    const handle = await built();

    // A Save with nothing typed: another field was changed.
    handle.clearDraft();
    await pause(50);
    expect(offerBar()).not.toBeNull();
    expect(textOf(kept('unanswered')?.doc)).toBe('Bản nháp');

    // A Save of words typed since, which were the draft kept until then; one more is not saved yet.
    handle.insertContent('Mới');
    await until(() => textOf(kept('unanswered')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    handle.insertContent(' hơn');
    handle.clearDraft();
    await pause(DRAFT_SAVE_DELAY_MS + 100);
    expect(textOf(kept('unanswered')?.doc)).toBe('Bản nháp');
    expect(offerBar()).not.toBeNull();

    // The page is left while the next Save is on its way, and opened again.
    handle.insertContent('!');
    mounted.destroy();
    expect(textOf(kept('unanswered')?.doc)).toContain('!');
    handle.clearDraft();
    expect(textOf(kept('unanswered')?.doc)).toBe('Bản nháp');
    mounted = mountEditor(element, { ...props, defaultValue: '<p>Đã lưu Mới hơn</p>' });
    await until(() => offerBar() !== null);
    offerButton('Restore')!.click();
    await until(() => content() === 'Bản nháp');
  });

  it('drops an offered draft with Discard after a Save, and with a Save that comes after its answer', async () => {
    const open = async (key: string) => {
      keep(key, 'Bản nháp');
      mounted?.destroy();
      mounted = mountEditor(element, { host: { storage }, draft: { key }, defaultValue: '<p>Đã lưu</p>' });
      await until(() => offerBar() !== null);

      return built();
    };
    const saved = await open('saved-then-discarded');
    saved.insertContent('Mới');
    await until(() => textOf(kept('saved-then-discarded')?.doc).includes('Mới'), DRAFT_SAVE_DELAY_MS + 2000);
    saved.clearDraft();
    offerButton('Discard')!.click();
    await until(() => offerBar() === null);
    expect(kept('saved-then-discarded')).toBeNull();

    const restored = await open('restored-then-saved');
    offerButton('Restore')!.click();
    await until(() => offerBar() === null);
    restored.clearDraft();
    await pause(DRAFT_SAVE_DELAY_MS + 100);
    expect(kept('restored-then-saved')).toBeNull();
  });

  it('drops an offered draft with a Save of the same words', async () => {
    keep('same', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'same' }, defaultValue: '<p>Bản</p>' });
    await until(() => offerBar() !== null);
    const handle = await built();

    handle.setContent('<p>Bản nháp</p>');
    handle.clearDraft();
    await until(() => offerBar() === null);
    expect(kept('same')).toBeNull();
  });

  it('shows no offer while the editor takes no edits', async () => {
    keep('locked', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'locked' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);

    mounted.update({ readOnly: true });
    await until(() => offerBar() === null);
    expect(element.querySelector('.ProseMirror')?.hasAttribute('aria-describedby')).toBe(false);

    mounted.update({ readOnly: false });
    await until(() => offerBar() !== null);
  });

  it('names the offer as the description in the same change that draws it, and takes it off with it', async () => {
    // Each batch a MutationObserver is given holds the changes of one turn of
    // the page: the offer and the description must come and go in the same.
    const batches: MutationRecord[][] = [];
    const observer = new MutationObserver((records) => batches.push(records));
    observer.observe(element, { subtree: true, childList: true, attributeFilter: ['aria-describedby'] });
    const described = (records: MutationRecord[]) =>
      records.some((record) => record.type === 'attributes' && record.attributeName === 'aria-describedby');
    try {
      keep('together', 'Bản nháp');
      mounted = mountEditor(element, { host: { storage }, draft: { key: 'together' }, defaultValue: '<p>Đã lưu</p>' });
      await until(() => offerBar() !== null && element.querySelector('.ProseMirror[aria-describedby]') !== null);
      const bar = offerBar() as Element;
      const drawn = batches.find((records) =>
        records.some((record) => [...record.addedNodes].some((node) => node === bar || node.contains(bar))),
      );
      expect(drawn && described(drawn)).toBe(true);

      batches.length = 0;
      mounted.update({ readOnly: true });
      await until(() => offerBar() === null && element.querySelector('.ProseMirror[aria-describedby]') === null);
      const gone = batches.find((records) =>
        records.some((record) => [...record.removedNodes].some((node) => node === bar || node.contains(bar))),
      );
      expect(gone && described(gone)).toBe(true);
    } finally {
      observer.disconnect();
    }
  });

  it('takes edits in the same change that draws the offer, and stops in the one that takes it off', async () => {
    keep('as-one', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'as-one' }, defaultValue: '<p>Đã lưu</p>' });
    await until(() => offerBar() !== null);
    const editable = () => element.querySelector('.ProseMirror')?.getAttribute('contenteditable');
    // Each batch a MutationObserver is given holds the changes of one turn of the page.
    const batches: MutationRecord[][] = [];
    const observer = new MutationObserver((records) => batches.push(records));
    observer.observe(element, { subtree: true, childList: true, attributeFilter: ['contenteditable'] });
    const offerIn = (records: MutationRecord[]) =>
      records.some((record) =>
        [...record.addedNodes, ...record.removedNodes].some(
          (node) =>
            node instanceof Element && (node.matches('.zre-draft-offer') || node.querySelector('.zre-draft-offer')),
        ),
      );
    const editableIn = (records: MutationRecord[]) =>
      records.some((record) => record.type === 'attributes' && record.attributeName === 'contenteditable');
    try {
      // The host loading its value again, then the reader's view.
      for (const [props, shown] of [
        [{ ready: false }, false],
        [{ ready: true }, true],
        [{ readOnly: true }, false],
        [{ readOnly: false }, true],
      ] as const) {
        mounted.update(props);
        await until(() => (offerBar() !== null) === shown && editable() === String(shown));
      }
      await pause(20);

      const marks = batches
        .map((records) => [offerIn(records) ? 'offer' : '', editableIn(records) ? 'editable' : ''].join(' ').trim())
        .filter(Boolean);
      expect(marks).toEqual(['offer editable', 'offer editable', 'offer editable', 'offer editable']);
    } finally {
      observer.disconnect();
    }
  });

  it('warns once when the key changes after the editor is built, and keeps the first', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mounted = mountEditor(element, { host: { storage }, draft: { key: 'first' } });
      const handle = await built();

      mounted.update({ draft: { key: 'second' } });
      await until(() => warn.mock.calls.length > 0);
      // Changed again, in a render of its own: said once all the same.
      mounted.update({ draft: { key: 'third' } });
      await pause(50);
      expect(warn).toHaveBeenCalledTimes(1);

      handle.insertContent('Một');
      await until(() => kept('first') !== null, DRAFT_SAVE_DELAY_MS + 2000);
      expect(kept('second')).toBeNull();
      expect(kept('third')).toBeNull();
    } finally {
      warn.mockRestore();
    }
  });

  it('says nothing when the draft holds what the editor holds', async () => {
    keep('same', 'Giống nhau');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'same' }, defaultValue: '<p>Giống nhau</p>' });
    await built();
    await pause(50);

    expect(notice()).toBe('');
  });

  it('saves a change once typing pauses, and drops the draft on clearDraft', async () => {
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'comment' } });
    const handle = await built();

    const timers = vi.spyOn(globalThis, 'setTimeout');
    handle.insertContent('Một');
    // One change waits for a pause only, not as long as nonstop typing may.
    expect(timers.mock.calls.map(([, wait]) => wait)).toContain(DRAFT_SAVE_DELAY_MS);
    timers.mockRestore();
    expect(kept('comment')).toBeNull();
    await until(() => kept('comment') !== null, DRAFT_SAVE_DELAY_MS + 2000);
    expect(textOf(kept('comment')?.doc)).toBe('Một');

    handle.insertContent(' hai');
    handle.clearDraft();
    await pause(DRAFT_SAVE_DELAY_MS + 100);
    expect(kept('comment')).toBeNull();
  });

  it('saves typing that never pauses, each change a moment later at the latest', async () => {
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'nonstop' }, profile: 'comment' });
    const handle = await built();
    const typed: { word: string; at: number }[] = [];
    // Well past what the timers of a busy machine run late.
    const late = DRAFT_SAVE_WITHIN_MS + 500;

    while (typed.length === 0 || Date.now() - typed[0]!.at < late + 800) {
      const word = `[${typed.length}]`;
      handle.insertContent(word);
      typed.push({ word, at: Date.now() });
      await pause(DRAFT_SAVE_DELAY_MS / 8);

      const saved = textOf(kept('nonstop')?.doc);
      const missing = typed.filter(({ word: each, at }) => Date.now() - at > late && !saved.includes(each));
      expect(missing).toEqual([]);
    }
    expect(textOf(kept('nonstop')?.doc)).toContain('[0]');
  });

  it('writes nothing while nothing changes', async () => {
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'still' } });
    const handle = await built();
    handle.insertContent('Đứng yên');
    await until(() => kept('still') !== null, DRAFT_SAVE_DELAY_MS + 2000);

    const write = vi.spyOn(storage, 'setItem');
    const { editor } = element.querySelector('.ProseMirror') as unknown as { editor: Editor };
    for (let at = 1; at < 6; at += 1) {
      editor.commands.setTextSelection(at);
      await pause(100);
    }
    await pause(DRAFT_SAVE_WITHIN_MS + 200);
    window.dispatchEvent(new Event('pagehide'));

    expect(write).not.toHaveBeenCalled();
  });

  it('saves a waiting change at once when the page hides', async () => {
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'hidden' } });
    const handle = await built();

    handle.insertContent('Ẩn đi');
    window.dispatchEvent(new Event('pagehide'));

    expect(textOf(kept('hidden')?.doc)).toBe('Ẩn đi');
  });

  it('keeps a waiting change when the editor is taken out', async () => {
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'closed' } });
    const handle = await built();

    handle.insertContent('Đóng lại');
    mounted.destroy();
    mounted = null;

    expect(textOf(kept('closed')?.doc)).toBe('Đóng lại');
  });

  it('drops the draft once the person empties the editor', async () => {
    keep('emptied', 'Sẽ xoá');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'emptied' } });
    await until(() => notice() === 'Draft restored.');
    const handle = await built();

    handle.setContent('');
    handle.insertContent(' ');
    window.dispatchEvent(new Event('pagehide'));

    expect(kept('emptied')).toBeNull();
  });

  it('offers a draft only once the editor takes edits, after the value the host loads', async () => {
    keep('later', 'Bản nháp');
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'later' }, ready: false });
    const handle = await built();
    await pause(50);

    expect(notice()).toBe('');
    expect(content()).toBe('');

    handle.setContent('<p>Đã tải</p>');
    mounted.update({ ready: true });
    await until(() => offerBar() !== null);
    expect(content()).toBe('Đã tải');

    // What the host loads is no draft: the one kept stays.
    await pause(DRAFT_SAVE_DELAY_MS + 100);
    expect(textOf(kept('later')?.doc)).toBe('Bản nháp');
  });

  it('keeps no draft for a live document', async () => {
    keep('live', 'Cũ');
    const shared = new Doc();
    const collaboration = collaborationExtensions({
      doc: shared,
      field: 'zdoc',
      provider: { awareness: new Awareness(shared) },
      user: { id: 'u1', name: 'An', color: '#0a7cff' },
    });
    mounted = mountEditor(element, { host: { storage }, draft: { key: 'live' }, collaboration });
    const handle = await built();

    handle.insertContent('Mới');
    window.dispatchEvent(new Event('pagehide'));
    await pause(50);

    expect(notice()).toBe('');
    expect(textOf(kept('live')?.doc)).toBe('Cũ');
  });
});

describe('useDraft', () => {
  const act_ = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let wasAct: boolean | undefined;
  let editor: Editor;
  let root: Root;
  const notices = { shown: null as EditorNotice | null };

  // act() flushes React's renders and effects in place.
  beforeAll(() => {
    wasAct = act_.IS_REACT_ACT_ENVIRONMENT;
    act_.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    act_.IS_REACT_ACT_ENVIRONMENT = wasAct;
  });

  // An empty editor with a draft kept: it comes back, with its notice.
  beforeEach(async () => {
    const items = new Map<string, string>();
    const storage: EditorStorage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
    };
    writeDraft(storage, 'own', doc('Bản nháp'), { now: Date.now(), ttlDays: 7 });
    editor = new Editor({ element: document.createElement('div'), extensions: createSchemaExtensions() });
    notices.shown = null;
    const notify: Dispatch<SetStateAction<EditorNotice | null>> = (next) => {
      notices.shown = typeof next === 'function' ? next(notices.shown) : next;
    };
    const translate = { current: ((_key: string, english: string) => english) as EditorTranslate };
    const Harness = () => {
      useDraft(editor, { draft: { key: 'own' }, storage, editable: true, allowedSchema: () => 2, notify, translate });

      return null;
    };
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
  });

  afterEach(() => {
    act(() => root.unmount());
    editor.destroy();
  });

  it('lets its notice stand while only the caret moves', () => {
    expect(notices.shown?.text).toBe('Draft restored.');

    editor.commands.setTextSelection({ from: 1, to: 3 });
    expect(notices.shown?.text).toBe('Draft restored.');

    editor.commands.insertContent('!');
    expect(notices.shown).toBeNull();
  });

  it('withdraws only its own notice: one the editor said since stays', () => {
    notices.shown = { text: 'Code copied.', undo: false };
    editor.commands.insertContent('!');

    expect(notices.shown?.text).toBe('Code copied.');
  });
});

describe('useDraft beside other words', () => {
  const act_ = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let wasAct: boolean | undefined;
  let editor: Editor;
  let root: Root;
  let storage: EditorStorage;
  const seen = { notice: null as EditorNotice | null, offer: null as DraftOffer | null };

  beforeAll(() => {
    wasAct = act_.IS_REACT_ACT_ENVIRONMENT;
    act_.IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterAll(() => {
    act_.IS_REACT_ACT_ENVIRONMENT = wasAct;
  });

  // An editor holding other words, and a draft kept: it is offered.
  beforeEach(async () => {
    const items = new Map<string, string>();
    storage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, String(value));
      },
      removeItem: (key) => {
        items.delete(key);
      },
    };
    writeDraft(storage, 'own', doc('Bản nháp'), { now: Date.now(), ttlDays: 7 });
    editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: '<p>Đã lưu</p>',
    });
    seen.notice = null;
    seen.offer = null;
    const notify: Dispatch<SetStateAction<EditorNotice | null>> = (next) => {
      seen.notice = typeof next === 'function' ? next(seen.notice) : next;
    };
    const translate = { current: ((_key: string, english: string) => english) as EditorTranslate };
    const Harness = () => {
      seen.offer = useDraft(editor, {
        draft: { key: 'own' },
        storage,
        editable: true,
        allowedSchema: () => 2,
        notify,
        translate,
      }).offer;

      return null;
    };
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(Harness)));
  });

  afterEach(() => {
    act(() => root.unmount());
    editor.destroy();
  });

  it('never writes a discarded draft back once a change has ended its Undo', () => {
    act(() => seen.offer!.discard());
    const undo = seen.notice?.action;
    expect(seen.notice?.text).toBe('Draft discarded.');
    expect(readDraft(storage, 'own', Date.now())).toBeNull();

    editor.commands.insertContent('!');
    expect(seen.notice).toBeNull();

    // A press that comes too late, from a button still on screen a moment.
    act(() => undo!.run({ refocus: false }));
    expect(seen.offer).toBeNull();
    expect(readDraft(storage, 'own', Date.now())).toBeNull();
  });
});
