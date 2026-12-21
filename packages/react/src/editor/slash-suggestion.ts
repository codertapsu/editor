import { type Editor, Extension, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { exitSuggestion, Suggestion, type SuggestionProps } from '@tiptap/suggestion';

import type { SlashAction } from '../models/slash-action.model.js';
import type { SlashItem } from '../models/slash-item.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';

import { matchSlashItems } from './slash-items.js';
import type { Store } from './store.js';
import { closeSuggestion, suggestionKeyDown } from './suggestion-menu.js';
import { startsSuggestion } from './suggestion-start.js';

/** What finishes after the menu: a file to pick, a link to embed, a table's size, an emoji, a chip. */
export type SlashLater = Exclude<SlashAction, { kind: 'command' }>;

interface SlashSuggestionOptions {
  /** What this editor's list renders: the one "@" and ":" use too. */
  menu: Store<SuggestionMenu>;
  /** Whether "/" opens the menu at all: notes on desktop. Read on every "/". */
  enabled: () => boolean;
  /** What may be offered here and now: the profile, the schema ceiling, the block at the caret. */
  items: (editor: Editor) => SlashItem[];
  /**
   * Starts what finishes later. "/query" stays in the text until what it makes
   * lands, and is replaced then, in the same transaction.
   */
  later: (action: SlashLater, range: Range) => void;
}

/**
 * The "/" menu on desktop notes: turn the current block into another, or
 * insert one. It starts as ":" does (after a space or at a line start, never
 * in code) and reads the document after every transaction, never keys, so
 * an IME's composition is never cut. "/" alone lists everything; what is
 * typed after it filters, and a query that matches nothing closes the list
 * and leaves Enter, Space and Tab, and the text, to the editor ("/home",
 * "1/2" and "and/or" stay as typed). Escape closes it until the next "/".
 *
 * A pick that acts at once takes "/query" out in the same transaction: one
 * undo step. One that finishes later (a file, an embed's link, a table's
 * size, an emoji, a chip's search or day) leaves "/query" until it lands in
 * its place.
 */
export function createSlashSuggestion({ menu, enabled, items, later }: SlashSuggestionOptions) {
  const pluginKey = new PluginKey('zreSlashSuggestion');

  const show = (props: SuggestionProps<SlashItem, SlashItem>): void => {
    // The items are in memory: their answer is a microtask away.
    if (props.loading) {
      return;
    }
    if (props.items.length === 0) {
      closeSuggestion(menu, 'slash');

      return;
    }
    menu.set({
      open: true,
      kind: 'slash',
      loading: false,
      items: props.items.map((item) => ({ id: item.id, name: item.label, icon: item.icon })),
      index: 0,
      rect: props.clientRect ?? null,
      select: (choice) => {
        const item = props.items.find((candidate) => candidate.id === choice.id);
        if (item) {
          props.command(item);
        }
      },
    });
  };

  return Extension.create({
    name: 'zreSlashSuggestion',
    // Its keys before "@"'s, as ":" has: "@" takes spaces, so both can be active.
    priority: 101,

    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem, SlashItem>({
          editor: this.editor,
          pluginKey,
          char: '/',
          allowedPrefixes: [' ', '\u00a0'],
          allow: ({ editor, state, range }) => editor.isEditable && enabled() && startsSuggestion(state, range),
          items: ({ editor, query }) => matchSlashItems(items(editor), query),
          command: ({ editor, range, props: item }) => {
            if (!editor.isEditable) {
              return;
            }
            const { action } = item;
            if (action.kind === 'command') {
              action.run(editor.chain().focus().deleteRange(range), editor).run();

              return;
            }
            exitSuggestion(editor.view, pluginKey);
            later(action, range);
          },
          render: () => ({
            onStart: show,
            onUpdate: show,
            onExit: () => closeSuggestion(menu, 'slash'),
            onKeyDown: ({ event }) => suggestionKeyDown(menu, event, 'slash'),
          }),
        }),
      ];
    },
  });
}
