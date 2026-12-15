import { type ChainedCommands, Extension } from '@tiptap/core';
import { type EditorState, PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion';

import type { SuggestionMenu } from '../models/suggestion-menu.model.js';
import type { MentionCandidate, MentionSource } from '../rich-editor.models.js';

import { findMentionOptions } from './mention-options.js';
import { SAFE_INSERT } from './safe-insert.js';
import type { Store } from './store.js';
import { closeSuggestion, suggestionKeyDown } from './suggestion-menu.js';

/**
 * Types "@" for the toolbar and sheet buttons, after a space when the caret
 * follows a word: Suggestion only starts after a space or at a line start.
 */
export function insertMentionTrigger(chain: ChainedCommands, state: EditorState): ChainedCommands {
  const { $from } = state.selection;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset, undefined, '\ufffc');

  return chain.insertContent(before === '' || /\s/.test(before) ? '@' : ' @');
}

interface MentionSuggestionOptions {
  /** Read on every query, so a member list that arrives late is used. */
  getResource: () => MentionSource | undefined;
  /** What this editor's docked list renders. One per editor: a page can hold several. */
  menu: Store<SuggestionMenu>;
}

/**
 * `@` mentions. Suggestion reads the trigger and query from the DOCUMENT after
 * every transaction, never from keydown, so it works the same with Android
 * IMEs (key "Unidentified", keyCode 229), iOS autocorrect, Telex and VNI
 * composition, and dictation. Inserts editor-core's `mention` atom, whose id
 * is the user id comments report as mentionedUserIds.
 */
export function createMentionSuggestion({ getResource, menu }: MentionSuggestionOptions) {
  const show = (props: SuggestionProps<MentionCandidate, MentionCandidate>): void => {
    // Spaces are allowed (Vietnamese names have them), so a query that matches
    // nobody is just text: keep the list closed and leave Enter to the editor.
    if (props.items.length === 0) {
      closeSuggestion(menu, 'mention');

      return;
    }
    menu.set({
      open: true,
      kind: 'mention',
      loading: false,
      items: props.items,
      index: 0,
      rect: props.clientRect ?? null,
      select: (item) => {
        // The list hands back one of these options.
        const option = props.items.find((candidate) => candidate === item);
        if (option) {
          props.command(option);
        }
      },
    });
  };

  return Extension.create({
    name: 'zraMentionSuggestion',

    addProseMirrorPlugins() {
      return [
        Suggestion<MentionCandidate, MentionCandidate>({
          editor: this.editor,
          pluginKey: new PluginKey('zraMentionSuggestion'),
          char: '@',
          allowSpaces: true,
          // A no-break space too: some keyboards insert one before a typed "@".
          allowedPrefixes: [' ', '\u00a0'],
          // No resource, no list: "@" stays plain text.
          allow: () => Boolean(getResource()),
          items: ({ query }) => findMentionOptions(query, getResource()),
          command: ({ editor, range, props }) => {
            // Reuse a space that is already there, as Tiptap's Mention does.
            const after = editor.state.selection.$to.nodeAfter;
            const to = after?.text?.startsWith(' ') ? range.to + 1 : range.to;
            editor
              .chain()
              .focus()
              .insertContentAt(
                { from: range.from, to },
                [
                  { type: 'mention', attrs: { id: props.id, label: props.name, kind: 'user' } },
                  { type: 'text', text: ' ' },
                ],
                SAFE_INSERT,
              )
              .run();
          },
          render: () => ({
            onStart: show,
            onUpdate: show,
            onExit: () => closeSuggestion(menu, 'mention'),
            onKeyDown: ({ event }) => suggestionKeyDown(menu, event, 'mention'),
          }),
        }),
      ];
    },
  });
}
