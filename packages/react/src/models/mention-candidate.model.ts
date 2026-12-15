/** One person the "@" list offers. `id` is what the mention stores. */
export interface MentionCandidate {
  id: string;
  name: string;
  /** An avatar's address; without one, a coloured initial. */
  avatar?: string;
  meta?: Record<string, unknown>;
}
