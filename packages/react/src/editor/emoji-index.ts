import type { EmojiMartData } from '@emoji-mart/data';

import type { SuggestionItem } from '../models/suggestion-item.model.js';

import { fold } from './mention-options.js';

/** At most this many emoji in the list: it must fit above the keyboard, as the names do. */
export const EMOJI_LIST_LIMIT = 8;

/** The list opens from this many characters after ":", so ":D" and ":P" stay text. */
export const EMOJI_MIN_QUERY = 2;

/** What may follow ":", folded: emoji-mart's names are made of these ("+1", "e-mail", "smiling_imp"). */
const QUERY = /^[\p{L}\p{N}_+-]+$/u;

/**
 * Vietnamese words, folded as people type them without tone marks, to the
 * English words that find their emoji: matched alongside emoji-mart's own
 * names, from their first two letters.
 */
const VIETNAMESE: readonly (readonly [string, readonly string[]])[] = [
  ['cuoi', ['laugh', 'smile']], // cười
  ['tim', ['heart']],
  ['buon', ['sad']], // buồn
  ['khoc', ['cry']], // khóc
  ['thich', ['like', 'thumbsup']], // thích
  ['ok', ['ok']],
  ['lua', ['fire']], // lửa
  ['sao', ['star']],
  ['tiec', ['tada', 'party']], // tiệc: 🎉 first, of all that keyword "party"
  ['camon', ['pray', 'thanks']], // cảm ơn
];

interface EmojiEntry {
  id: string;
  glyph: string;
  /** The id and emoji-mart's other names for it ("thumbsup" is "+1"), folded. */
  names: readonly string[];
  /** Every word of those names, of the English name, and the keywords, folded. */
  words: readonly string[];
  /** emoji-mart's order: by category, smileys first. */
  order: number;
}

/** How closely a term names an emoji: 0 exactly, 1 a name starts with it, 2 a word does; null not at all. */
function closeness(entry: EmojiEntry, term: string): 0 | 1 | 2 | null {
  if (entry.names.includes(term)) {
    return 0;
  }
  if (entry.names.some((name) => name.startsWith(term))) {
    return 1;
  }

  return entry.words.some((word) => word.startsWith(term)) ? 2 : null;
}

const wordsOf = (text: string): string[] =>
  fold(text)
    .split(/[\s_-]+/u)
    .filter(Boolean);

/** [0 for an exact name else 1, tier, place within it]: lower is better. */
type Rank = readonly [number, number, number];

const byRank = (a: Rank, b: Rank): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/**
 * The ":" suggestion's emoji, searched as you type. Synchronous (emoji-mart's
 * own search is not), so the list follows every keystroke.
 *
 * The order: an exact name first, the query's (":fire") or a Vietnamese
 * word's (":tim" is ❤️); then the emoji the user picked last, most recent
 * first; then by how well the rest match: through the whole Vietnamese word,
 * a name that starts with the query, a Vietnamese word it starts, a word of
 * the name or a keyword it starts. Ties keep emoji-mart's order.
 */
export class EmojiIndex {
  private constructor(private readonly entries: readonly EmojiEntry[]) {}

  /**
   * Built from emoji-mart's data once its init() has run on it: the
   * categories then hold only what this device can draw (an older phone
   * lacks the newest emoji). Its "frequent" category is left out.
   */
  public static fromData(data: EmojiMartData): EmojiIndex {
    const otherNames = new Map<string, string[]>();
    for (const [alias, id] of Object.entries(data.aliases ?? {})) {
      otherNames.set(id, [...(otherNames.get(id) ?? []), alias]);
    }
    const entries: EmojiEntry[] = [];
    const seen = new Set<string>();
    for (const category of data.categories) {
      if (category.id === 'frequent') {
        continue;
      }
      for (const id of category.emojis) {
        const emoji = typeof id === 'string' ? data.emojis[id] : undefined;
        const glyph = emoji?.skins[0]?.native;
        if (!emoji || !glyph || seen.has(emoji.id)) {
          continue;
        }
        seen.add(emoji.id);
        const names = [emoji.id, ...(otherNames.get(emoji.id) ?? [])].map(fold);
        const words = new Set([...names.flatMap(wordsOf), ...wordsOf(emoji.name), ...(emoji.keywords ?? []).map(fold)]);
        entries.push({ id: emoji.id, glyph, names, words: [...words], order: entries.length });
      }
    }

    return new EmojiIndex(entries);
  }

  /** The emoji for what follows ":", `recents` (ids, most recent first) ranked up; none under two characters. */
  public search(query: string, recents: readonly string[] = []): SuggestionItem[] {
    const wanted = fold(query.trim());
    if ([...wanted].length < EMOJI_MIN_QUERY || !QUERY.test(wanted)) {
      return [];
    }
    const vietnamese = VIETNAMESE.filter(([word]) => word.startsWith(wanted));
    const recent = new Map(recents.map((id, rank) => [id, rank]));
    const found: { entry: EmojiEntry; rank: Rank }[] = [];
    for (const entry of this.entries) {
      const ranks: Rank[] = [];
      const own = closeness(entry, wanted);
      if (own !== null) {
        ranks.push(own === 0 ? [0, 0, 0] : [1, own === 1 ? 2 : 4, 0]);
      }
      for (const [word, terms] of vietnamese) {
        terms.forEach((term, index) => {
          const close = closeness(entry, term);
          if (close === null) {
            return;
          }
          if (word !== wanted) {
            // A word begun: after the names the query begins.
            ranks.push([1, 3, close * terms.length + index]);
          } else {
            // The whole word: its term's exact name is exact; what it only begins
            // comes before the names the query begins.
            ranks.push(close === 0 ? [0, 1, index] : [1, 1, close * terms.length + index]);
          }
        });
      }
      const best = ranks.sort(byRank)[0];
      if (best) {
        found.push({ entry, rank: best });
      }
    }
    const recency = (id: string) => recent.get(id) ?? Number.POSITIVE_INFINITY;
    found.sort(
      (a, b) =>
        a.rank[0] - b.rank[0] ||
        recency(a.entry.id) - recency(b.entry.id) ||
        byRank(a.rank, b.rank) ||
        a.entry.order - b.entry.order,
    );

    return found
      .slice(0, EMOJI_LIST_LIMIT)
      .map(({ entry }) => ({ id: entry.id, name: `:${entry.id}:`, glyph: entry.glyph }));
  }
}
