import type { MentionCandidate } from './mention-candidate.model.js';
import type { MentionOffer } from './mention-offer.model.js';

/**
 * Where the "@" list finds people: `initialData` when the whole list is at
 * hand, `fetcher` when it must be searched remotely. Without a source, "@"
 * lists nobody, and stored mentions still show.
 */
export interface MentionSource {
  fetcher?: (query: string) => Promise<MentionCandidate[]>;
  initialData?: MentionCandidate[];
  /**
   * Called once a person chosen from the list is in the text. For someone
   * who cannot open what is being written, it may give back an offer to let
   * them (MentionOffer); nothing, for nothing to say.
   */
  onPick?: (person: MentionCandidate) => MentionOffer | void;
}
