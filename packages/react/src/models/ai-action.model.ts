/**
 * What AI help is asked to do with its input (AiRequest.action), one of the
 * actions its sheet offers. The host's server turns each into its own
 * instructions; the editor only names them:
 *
 * - `fix`: the spelling and the grammar corrected, the wording kept;
 * - `diacritics`: Vietnamese typed without its accents given them back;
 * - `clearer`, `shorter`, `longer`: the same said more clearly, in fewer
 *   words, in more;
 * - `formal`, `friendly`: the same in a more formal tone, a friendlier one;
 * - `translate`: the input in the language of AiRequest.target;
 * - `summarise`: a short summary of the input;
 * - `actions`: the things to do that the input names, as a to-do list
 *   (`- [ ] ` lines);
 * - `continue`: what would come next after the input, alone: the answer is
 *   put in at the input's end, so it must not repeat the input.
 *
 * Every answer but `continue`'s stands in for the input, or goes below it.
 */
export type AiAction =
  | 'fix'
  | 'diacritics'
  | 'clearer'
  | 'shorter'
  | 'longer'
  | 'formal'
  | 'friendly'
  | 'translate'
  | 'summarise'
  | 'actions'
  | 'continue';
