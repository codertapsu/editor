import type { EmojiMartData } from '@emoji-mart/data';

import type { EmojiKit } from '../models/emoji-kit.model.js';
import type { EmojiPickerOptions } from '../models/emoji-picker-options.model.js';

import { EmojiIndex } from './emoji-index.js';
import { emojiMartTexts } from './emoji-mart-texts.js';

/**
 * emoji-mart and its data (about 535 KB), downloaded only when asked for:
 * dynamic imports, so a bundler puts both in an async chunk (one an app's
 * own emoji pickers can share), never in its entry chunk.
 */
const loadEmojiMart = () => Promise.all([import('emoji-mart'), import('@emoji-mart/data')]);

let kit: Promise<EmojiKit> | null = null;

/**
 * The ":" suggestion's emoji: downloaded on the first ":xx", never when an
 * editor mounts, then kept for the page, every editor sharing it. A failed
 * download is forgotten, so the next ":xx" tries again.
 */
export function loadEmojiKit(): Promise<EmojiKit> {
  kit ??= loadEmojiMart()
    .then(async ([mart, data]) => {
      // init() drops what this device cannot draw; the index takes what is left.
      await mart.init({ data: data.default });

      return {
        index: EmojiIndex.fromData(mart.Data as EmojiMartData),
        remember: (id: string) => mart.FrequentlyUsed.add({ id }),
      };
    })
    .catch((error: unknown) => {
      kit = null;
      throw error;
    });

  return kit;
}

/**
 * emoji-mart's picker for the emoji sheet, built on each opening so it takes
 * the theme and language of the moment. It records each pick in its own
 * record; the sheet's caller records it for the ":" list.
 */
export async function createEmojiPicker({
  theme,
  coarse,
  translate,
  onSelect,
}: EmojiPickerOptions): Promise<HTMLElement> {
  const [mart, data] = await loadEmojiMart();
  const picker: unknown = new mart.Picker({
    data: data.default,
    // Its words from the editor's catalog: given only a locale, emoji-mart fetches them from a CDN.
    i18n: emojiMartTexts(translate),
    theme,
    // As wide as the sheet; on touch, targets nearer 44px.
    dynamicWidth: true,
    emojiButtonSize: coarse ? 40 : 36,
    emojiSize: coarse ? 26 : 24,
    previewPosition: 'none',
    skinTonePosition: 'none',
    autoFocus: !coarse,
    onEmojiSelect: (emoji: { id?: unknown; native?: unknown }) => {
      if (typeof emoji.native === 'string' && emoji.native && typeof emoji.id === 'string') {
        onSelect(emoji.native, emoji.id);
      }
    },
  });

  return picker as HTMLElement;
}
