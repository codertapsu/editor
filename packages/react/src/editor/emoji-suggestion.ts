import { Extension } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion';

import type { EditorStorage } from '../models/editor-storage.model.js';
import type { EmojiKit } from '../models/emoji-kit.model.js';
import type { SuggestionItem } from '../models/suggestion-item.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';

import { loadEmojiKit } from './emoji-data.js';
import { EMOJI_MIN_QUERY } from './emoji-index.js';
import { recentEmoji, rememberEmoji } from './emoji-recents.js';
import type { Store } from './store.js';
import { closeSuggestion, suggestionKeyDown } from './suggestion-menu.js';
import { startsSuggestion } from './suggestion-start.js';

interface EmojiSuggestionOptions {
  /** What this editor's docked list renders: the one "@" uses too. */
  menu: Store<SuggestionMenu>;
  /** Where the recent picks are kept: the host's storage. Without one, nothing ranks up. */
  storage: EditorStorage | null;
  /** Downloads emoji-mart and builds the index; a spec hands in its own. */
  load?: () => Promise<EmojiKit>;
}

/**
 * ":" emoji, as in chat apps: ":fire" offers 🔥, and Vietnamese words
 * work without tone marks (":tim" is ❤️, ":cuoi" 😄). It starts after a
 * space or at a line start, lists from two characters, and never opens in
 * code. Like "@", it reads the document after every transaction, never keys,
 * so Telex, VNI and dictation work the same.
 *
 * The emoji data downloads on the first ":xx", not before; meanwhile the list
 * says so. A pick replaces the ":xx" with the emoji and a space, keeping the
 * text's marks, and ranks up next time, as the sheet's picks do.
 */
export function createEmojiSuggestion({ menu, storage, load = loadEmojiKit }: EmojiSuggestionOptions) {
  // Set once the first download is in: a search in memory then answers within
  // a microtask, too soon for a loading line to be worth drawing.
  let kit: EmojiKit | null = null;

  const show = (props: SuggestionProps<SuggestionItem, SuggestionItem>): void => {
    if (props.loading && kit) {
      return;
    }
    if (props.loading) {
      menu.set({
        open: true,
        kind: 'emoji',
        loading: true,
        items: [],
        index: 0,
        select: null,
        rect: props.clientRect ?? null,
      });

      return;
    }
    if (props.items.length === 0) {
      closeSuggestion(menu, 'emoji');

      return;
    }
    menu.set({
      open: true,
      kind: 'emoji',
      loading: false,
      items: props.items,
      index: 0,
      rect: props.clientRect ?? null,
      select: (item) => {
        // The list hands back one of these items.
        const picked = props.items.find((candidate) => candidate === item);
        if (picked) {
          props.command(picked);
        }
      },
    });
  };

  return Extension.create({
    name: 'zreEmojiSuggestion',
    // Its plugin before "@"'s, wherever it is listed: where both are active
    // ("@ 9h :ok", as "@" takes spaces), the list shows the emoji, so the
    // emoji's keys come first. Escape is the one either takes unasked.
    priority: 101,

    addProseMirrorPlugins() {
      return [
        Suggestion<SuggestionItem, SuggestionItem>({
          editor: this.editor,
          pluginKey: new PluginKey('zreEmojiSuggestion'),
          char: ':',
          // A no-break space too: some keyboards insert one before punctuation.
          allowedPrefixes: [' ', '\u00a0'],
          minQueryLength: EMOJI_MIN_QUERY,
          allow: ({ editor, state, range }) => editor.isEditable && startsSuggestion(state, range),
          items: async ({ query }) => {
            kit = await load();

            return kit.index.search(query, recentEmoji(storage));
          },
          command: ({ editor, range, props: item }) => {
            if (!editor.isEditable || !item.glyph) {
              return;
            }
            const glyph = item.glyph;
            // Reuse a space that is already there, as the mention does.
            const after = editor.state.doc.resolve(range.to).nodeAfter;
            const to = after?.isText && after.text?.startsWith(' ') ? range.to + 1 : range.to;
            editor
              .chain()
              .focus()
              .command(({ tr }) => {
                tr.insertText(`${glyph} `, range.from, to);

                return true;
              })
              .run();
            rememberEmoji(storage, item.id);
            kit?.remember(item.id);
          },
          render: () => ({
            onStart: show,
            onUpdate: show,
            onExit: () => closeSuggestion(menu, 'emoji'),
            onKeyDown: ({ event }) => suggestionKeyDown(menu, event, 'emoji'),
          }),
        }),
      ];
    },
  });
}
