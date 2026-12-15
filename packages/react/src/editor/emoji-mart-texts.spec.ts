import { init } from 'emoji-mart';

import emojiMartData, { type EmojiMartData } from '@emoji-mart/data';
import type { Mock } from 'vitest';

import { editorWord } from '../rich-editor-i18n.js';

import { emojiMartTexts } from './emoji-mart-texts.js';

describe("the editor's emojiMartTexts", () => {
  const data = emojiMartData as EmojiMartData;
  const original = globalThis.fetch;
  let fetch: Mock;

  beforeEach(() => {
    // Never answers: a request is seen, and nothing waits on it.
    fetch = vi.fn(() => new Promise<Response>(() => undefined));
    globalThis.fetch = fetch;
  });

  afterEach(() => {
    globalThis.fetch = original;
  });

  it("gives every word emoji-mart shows, from the editor's catalog", () => {
    const texts = emojiMartTexts((key, fallback) => editorWord('vi', key) ?? fallback);

    expect(texts.search).toBe('Tìm biểu tượng cảm xúc');
    expect(texts.pick).toBe('Chọn một biểu tượng cảm xúc…');
    expect(Object.keys(texts.categories).sort()).toEqual([
      'activity',
      'custom',
      'flags',
      'foods',
      'frequent',
      'nature',
      'objects',
      'people',
      'places',
      'search',
      'symbols',
    ]);
    expect(texts.skins).toMatchObject({ choose: 'Chọn tông màu da mặc định' });
    expect(emojiMartTexts((_key, fallback) => fallback).skins).toMatchObject({ 1: 'Default', 6: 'Dark' });
  });

  it('lets emoji-mart start without a request when it is handed them, whatever the locale', async () => {
    await init({ data, i18n: emojiMartTexts((_key, fallback) => fallback), locale: 'vi' });

    expect(fetch).not.toHaveBeenCalled();
  });
});
