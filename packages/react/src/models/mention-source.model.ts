import type { MentionCandidate } from './mention-candidate.model.js';

/**
 * Where the "@" list finds people: `initialData` when the whole list is at
 * hand, `fetcher` when it must be searched remotely. Without a source, "@"
 * lists nobody, and stored mentions still show.
 */
export interface MentionSource {
  fetcher?: (query: string) => Promise<MentionCandidate[]>;
  initialData?: MentionCandidate[];
}
