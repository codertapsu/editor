import { type ChainedCommands, Extension } from '@tiptap/core';
import { type EditorState, PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion';

import type { SuggestionItem } from '../models/suggestion-item.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';
import type { MentionCandidate, MentionSource } from '../rich-editor.models.js';

import { chipFits } from './chip-fits.js';
import { type DateChoice, peopleThenDays } from './date-chips.js';
import { findMentionOptions, MENTION_LIST_LIMIT } from './mention-options.js';
import { SAFE_INSERT } from './safe-insert.js';
import type { Store } from './store.js';
import { closeSuggestion, loadSuggestionList, suggestionKeyDown } from './suggestion-menu.js';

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
  /**
   * The days "@" lists once a number follows it, read on every query: the
   * editor's language ("vi" or "en") where the surface offers them, null
   * where "@" lists people only. Without it, "@" lists people only.
   */
  dates?: () => { locale: string } | null;
  /** Told once a person chosen here is in the text (MentionSource.onPick). */
  picked?: (person: MentionCandidate) => void;
  /** What this editor's docked list renders. One per editor: a page can hold several. */
  menu: Store<SuggestionMenu>;
}

/** A choice "@" offers: a person, or a day. */
type AtChoice = { kind: 'user'; person: MentionCandidate } | ({ kind: 'date' } & DateChoice);

/** How a choice is drawn in the list: a person by their picture, a day by its icon and its date. */
function listed(choice: AtChoice): SuggestionItem {
  if (choice.kind === 'date') {
    return { id: `date:${choice.iso}`, name: choice.label, icon: 'event', detail: choice.stored };
  }
  const { id, name, avatar, detail } = choice.person;

  return { id, name, ...(avatar ? { avatar } : {}), ...(detail ? { detail } : {}) };
}

/** Whether what follows "@" can be a day: a number starts one ("25/12"), and no name. */
const startsAsDay = (query: string): boolean => /^\s*\d/u.test(query);

/**
 * `@` mentions, and days. Suggestion reads the trigger and query from the
 * DOCUMENT after every transaction, never from keydown, so it works the same
 * with Android IMEs (key "Unidentified", keyCode 229), iOS autocorrect, Telex
 * and VNI composition, and dictation. A person goes in as editor-core's
 * `mention` atom, whose id is the user id comments report as
 * mentionedUserIds.
 *
 * "@" is for people: words after it list no days, whatever they could mean
 * ("@m" is Mai and Minh, never "mai", tomorrow). Where the surface offers
 * days (`dates`), a number lists them ("@25/12"): up to three, after anyone
 * whose name has it, the best one always shown. A day goes in as a mention of
 * kind 'date': its id the day, its label the day with its year
 * (date-chips.ts). Days are built in: "@" lists them where the host lends no
 * people. Any day is in "+" and "/" too, in a calendar.
 */
export function createMentionSuggestion({ getResource, dates, picked, menu }: MentionSuggestionOptions) {
  const show = (props: SuggestionProps<AtChoice, AtChoice>): void => {
    // Spaces are allowed (Vietnamese names have them), so a query that matches
    // nobody is just text: keep the list closed and leave Enter to the editor.
    if (props.items.length === 0) {
      closeSuggestion(menu, 'mention');

      return;
    }
    const shown = new Map(props.items.map((choice) => [listed(choice), choice]));
    menu.set({
      open: true,
      kind: 'mention',
      loading: false,
      items: [...shown.keys()],
      index: 0,
      rect: props.clientRect ?? null,
      select: (item) => {
        // The list hands back one of these options.
        const choice = shown.get(item);
        if (choice) {
          props.command(choice);
        }
      },
    });
  };

  return Extension.create({
    name: 'zraMentionSuggestion',

    addProseMirrorPlugins() {
      return [
        Suggestion<AtChoice, AtChoice>({
          editor: this.editor,
          pluginKey: new PluginKey('zraMentionSuggestion'),
          char: '@',
          allowSpaces: true,
          // A no-break space too: some keyboards insert one before a typed "@".
          allowedPrefixes: [' ', '\u00a0'],
          // Neither people nor days, no list: "@" stays plain text; as it
          // does where no chip may go (chipFits): code, a section's or a tab's title.
          allow: ({ editor, state, range }) =>
            editor.isEditable &&
            (Boolean(getResource()) || Boolean(dates?.())) &&
            chipFits(state, range.from, range.to),
          items: async ({ query }) => {
            const days = startsAsDay(query) ? dates?.() : null;
            // A member search that fails lists no one; the days still show.
            // Days are read in the list's chunk (date-choices.ts), asked for
            // here as the list asks for it: one that failed is asked for again
            // with the next query, and while it can't be had, no days, as no
            // list shows to hold them.
            const [people, offered] = await Promise.all([
              findMentionOptions(query, getResource()).catch((): MentionCandidate[] => []),
              days
                ? loadSuggestionList().then(
                    (list) => list.dateChoices(query, { locale: days.locale, now: new Date() }),
                    (): DateChoice[] => [],
                  )
                : [],
            ]);
            const shown = peopleThenDays(people, offered, MENTION_LIST_LIMIT);

            return [
              ...shown.people.map((person): AtChoice => ({ kind: 'user', person })),
              ...shown.days.map((day): AtChoice => ({ kind: 'date', ...day })),
            ];
          },
          command: ({ editor, range, props: choice }) => {
            // A list still open as the editor stopped taking edits puts nothing in.
            if (!editor.isEditable) {
              return;
            }
            // Reuse a space that is already there, as Tiptap's Mention does.
            const after = editor.state.selection.$to.nodeAfter;
            const to = after?.text?.startsWith(' ') ? range.to + 1 : range.to;
            const chip =
              choice.kind === 'date'
                ? { type: 'mention', attrs: { id: choice.iso, label: choice.stored, kind: 'date' } }
                : { type: 'mention', attrs: { id: choice.person.id, label: choice.person.name, kind: 'user' } };
            const placed = editor
              .chain()
              .focus()
              .insertContentAt({ from: range.from, to }, [chip, { type: 'text', text: ' ' }], SAFE_INSERT)
              .run();
            if (placed && choice.kind === 'user') {
              picked?.(choice.person);
            }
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
