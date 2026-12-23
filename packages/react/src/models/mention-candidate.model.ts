/** One person the "@" list offers. `id` is what the mention stores. */
export interface MentionCandidate {
  id: string;
  name: string;
  /** An avatar's address; without one, a coloured initial. */
  avatar?: string;
  /** A second, quieter line: who they are to the reader ("You", "Friend"). It also tells two of one name apart. */
  detail?: string;
  /** Other words that find them once typed whole, for the reader themselves say: "me". */
  aliases?: readonly string[];
  meta?: Record<string, unknown>;
}
