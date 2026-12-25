import { Extension, type JSONContent } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion';

import type { ReferenceItem } from '../models/reference-item.model.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { SuggestionItem } from '../models/suggestion-item.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';

import { chipFits } from './chip-fits.js';
import { CHIP_ICONS } from './chip-view.js';
import { SAFE_INSERT } from './safe-insert.js';
import type { Store } from './store.js';
import { closeSuggestion, SUGGESTION_CLOSED, suggestionKeyDown } from './suggestion-menu.js';
import { startsSuggestion } from './suggestion-start.js';

/** At most this many in the list, as "@" lists: it must fit above the keyboard. */
export const REFERENCE_LIST_LIMIT = 8;

/** How long typing pauses before the host is asked: one search for a word, not one a letter. */
export const REFERENCE_SEARCH_DELAY_MS = 200;

/** A list of the editor's: "#"'s, of tasks, or "[["'s, of notes and what else the host lends. */
type ReferenceList = 'task' | 'note';

/** What starts each list. */
export const REFERENCE_TRIGGERS: Readonly<Record<ReferenceList, string>> = { task: '#', note: '[[' };

/** A result in the list, of the kind whose provider found it. */
interface FoundReference extends ReferenceItem {
  kind: ReferenceKind;
}

/**
 * The list's places shared out among the kinds that found something: each
 * takes its next best in turn until the list is full, so many notes never
 * hide the one event. Each kind's stay together, in the kinds' order.
 */
export function shareOut<T>(found: readonly (readonly T[])[], limit = REFERENCE_LIST_LIMIT): T[] {
  const taken = found.map(() => 0);
  let left = limit;
  for (let rank = 0; left > 0 && found.some((each) => each.length > rank); rank += 1) {
    found.forEach((each, index) => {
      if (left > 0 && each.length > rank) {
        taken[index] = rank + 1;
        left -= 1;
      }
    });
  }

  return found.flatMap((each, index) => each.slice(0, taken[index]));
}

/**
 * The items a host's search gave, as the editor may use them: each with an id
 * editor-core keeps whole (at most 128 characters) and a label, each id once,
 * at most `limit`. Anything else is left out: the answer comes from outside.
 */
export function readReferenceItems(found: unknown, limit = REFERENCE_LIST_LIMIT): ReferenceItem[] {
  if (!Array.isArray(found)) {
    return [];
  }
  const items: ReferenceItem[] = [];
  const seen = new Set<string>();
  for (const entry of found as unknown[]) {
    if (items.length === limit) {
      break;
    }
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const { id, label, detail } = entry as Record<string, unknown>;
    const key = typeof id === 'string' ? id.trim() : '';
    const name = typeof label === 'string' ? label.trim().slice(0, 512) : '';
    if (!key || key.length > 128 || !name || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const more = typeof detail === 'string' ? detail.trim().slice(0, 512) : '';
    items.push(more ? { id: key, label: name, detail: more } : { id: key, label: name });
  }

  return items;
}

/** The chip a result becomes: editor-core's mention, of its kind. */
export const referenceChip = (kind: ReferenceKind, item: ReferenceItem): JSONContent => ({
  type: 'mention',
  attrs: { id: item.id, label: item.label, kind },
});

/**
 * What is searched for what was typed after the trigger, or null where the
 * trigger is not one: "#" needs one character first that is neither "#" nor
 * a space, so "# ", "## " and "### " still make headings, as they always
 * have. A note's name typed whole ("[[Kế hoạch]]") is searched without its
 * closing brackets.
 */
export function referenceQuery(list: ReferenceList, query: string): string | null {
  if (list === 'task') {
    return /^[^#\s]/u.test(query) ? query.trim() : null;
  }

  return query.replace(/\]\]\s*$/u, '').trim();
}

/** How many words a query holds. */
const wordsIn = (query: string) => query.split(/\s+/u).filter(Boolean).length;

/** Whether `query` is `before`, or `before` with words typed on after it, past a space. */
const wordsOn = (query: string, before: string) =>
  query === before || (query.startsWith(before) && /^\s/u.test(query.slice(before.length)));

interface ReferenceSuggestionOptions {
  kind: ReferenceList;
  /** The kinds it lists now, each with the host's provider, read on every trigger: none, and the trigger is plain text. */
  providers: () => readonly (readonly [ReferenceKind, ReferenceProvider])[];
  /** What this editor's docked list renders: the one "@", ":" and "/" use too. */
  menu: Store<SuggestionMenu>;
  /** How long typing pauses before a search; a spec may wait less. */
  delay?: number;
}

/**
 * "#" lists tasks, and "[[" notes, events, projects and drawings, from the
 * host's provider for each kind (EditorHost.references): no provider, no
 * list. The kinds "[[" searches are asked at once and share the list out
 * (shareOut), each result under its kind's icon; one that fails leaves the
 * others', and is said only where they found nothing. As "@" does, each reads the
 * trigger and what follows it from the DOCUMENT after every transaction,
 * never from keys, so Telex, VNI, a phone's keyboard and dictation work the
 * same; and each starts only after a space or at a line start, never in
 * code. "#" waits for one character that is neither "#" nor a space: a
 * heading typed as "# ", "## " or "### " still forms, and "C#" in a word is
 * a word.
 *
 * Names have spaces, so the query takes them. The host is asked once typing
 * pauses (200 ms), and a newer query aborts the older one's request. While
 * the next answer is on its way, the list keeps what it shows, so it never
 * flickers shut between letters; once a word has been typed past what it
 * answers, it takes no pick until the answer comes, and Enter is the
 * editor's: a pick would put the chip in place of those words too. A query
 * that finds nothing closes it and leaves the text, and Enter, to the
 * editor. One that fails, with no connection say, leaves both too, and a
 * quiet line says so where the list would be, since "nothing found" would
 * not be true; the next letter asks again. Words typed on after a query that found nothing are not asked
 * about: "#1 is the plan", typed on, is one search, not one a word; a longer
 * word is, since a host may need more of it to find anything.
 *
 * A pick puts the chip, `{ kind, id, label }`, and a space in place of the
 * trigger and query, where a chip may go (chipFits): never in code, nor in a
 * section's or a tab's title.
 */
export function createReferenceSuggestion({
  kind,
  providers,
  menu,
  delay = REFERENCE_SEARCH_DELAY_MS,
}: ReferenceSuggestionOptions) {
  const char = REFERENCE_TRIGGERS[kind];
  // The list as drawn, each item to the result it came from, and the query it answers.
  let shown = new Map<SuggestionItem, FoundReference>();
  let answers = '';
  // The last query that found nothing, while the trigger stays: words typed
  // on after it find nothing either, and are not asked about.
  let fruitless: string | null = null;
  // The last search failed, rather than found nothing.
  let failed = false;

  const pick =
    (props: SuggestionProps<FoundReference, FoundReference>) =>
    (item: SuggestionItem): void => {
      const result = shown.get(item);
      if (result) {
        props.command(result);
      }
    };

  const show = (props: SuggestionProps<FoundReference, FoundReference>): void => {
    const current = menu.get();
    if (props.loading) {
      // What shows stays, a pick taking the query as it is now: none once a
      // word has been typed past what it answers, which a pick would take.
      if (current.open && current.kind === kind && !current.failed) {
        const moved = wordsIn(referenceQuery(kind, props.query) ?? '') > wordsIn(answers);
        menu.set({ ...current, loading: moved, rect: props.clientRect ?? null, select: moved ? null : pick(props) });
      }

      return;
    }
    if (props.items.length === 0) {
      // "[[" alone, which nobody may mean as a link yet, says nothing.
      if (failed && referenceQuery(kind, props.query)) {
        menu.set({ ...SUGGESTION_CLOSED, open: true, kind, failed: true, rect: props.clientRect ?? null });
      } else {
        closeSuggestion(menu, kind);
      }

      return;
    }
    shown = new Map(
      props.items.map((item): [SuggestionItem, FoundReference] => [
        // Two kinds may use one id: the list tells its choices apart by it.
        {
          id: item.kind === kind ? item.id : `${item.kind}:${item.id}`,
          name: item.label,
          icon: CHIP_ICONS[item.kind],
          ...(item.detail ? { detail: item.detail } : {}),
        },
        item,
      ]),
    );
    answers = referenceQuery(kind, props.query) ?? '';
    menu.set({
      open: true,
      kind,
      loading: false,
      items: [...shown.keys()],
      mixed: kind === 'note' && providers().some(([each]) => each !== 'note'),
      index: 0,
      rect: props.clientRect ?? null,
      select: pick(props),
    });
  };

  const forget = () => {
    shown = new Map();
    answers = '';
    fruitless = null;
    failed = false;
  };

  return Extension.create({
    name: kind === 'task' ? 'zreTaskSuggestion' : 'zreNoteSuggestion',
    // Its keys before "@"'s, as ":" and "/" have: "@" takes spaces, so both can be active.
    priority: 101,

    addProseMirrorPlugins() {
      return [
        Suggestion<FoundReference, FoundReference>({
          editor: this.editor,
          pluginKey: new PluginKey(kind === 'task' ? 'zreTaskSuggestion' : 'zreNoteSuggestion'),
          char,
          allowSpaces: true,
          // A no-break space too: some keyboards insert one before a symbol.
          allowedPrefixes: [' ', '\u00a0'],
          debounce: delay,
          allow: ({ editor, state, range }) =>
            editor.isEditable &&
            providers().length > 0 &&
            startsSuggestion(state, range) &&
            chipFits(state, range.from, range.to),
          shouldShow: ({ query }) => referenceQuery(kind, query) !== null,
          items: async ({ query, signal }) => {
            const wanted = referenceQuery(kind, query);
            const sources = providers();
            if (wanted === null || sources.length === 0 || (fruitless !== null && wordsOn(wanted, fruitless))) {
              return [];
            }
            const answers = await Promise.allSettled(
              sources.map(async ([of, provider]) =>
                readReferenceItems(await provider.search(wanted, { signal })).map((item) => ({ ...item, kind: of })),
              ),
            );
            if (signal.aborted) {
              // A newer search took its place: it has not failed.
              return [];
            }
            const found = shareOut(answers.map((answer) => (answer.status === 'fulfilled' ? answer.value : [])));
            // A failed search is not an empty one: where nothing shows it is
            // said, and the next letter asks again.
            failed = answers.some((answer) => answer.status === 'rejected');
            if (found.length === 0 && !failed && wanted) {
              fruitless = wanted;
            }

            return found;
          },
          command: ({ editor, range, props: item }) => {
            if (!editor.isEditable) {
              return;
            }
            // Reuse a space that is already there, as the mention does.
            const after = editor.state.doc.resolve(range.to).nodeAfter;
            const to = after?.isText && after.text?.startsWith(' ') ? range.to + 1 : range.to;
            editor
              .chain()
              .focus()
              .insertContentAt(
                { from: range.from, to },
                [referenceChip(item.kind, item), { type: 'text', text: ' ' }],
                SAFE_INSERT,
              )
              .run();
          },
          render: () => ({
            onStart: (props) => {
              forget();
              show(props);
            },
            onUpdate: show,
            onExit: () => {
              forget();
              closeSuggestion(menu, kind);
            },
            onKeyDown: ({ event }) => suggestionKeyDown(menu, event, kind),
          }),
        }),
      ];
    },
  });
}
