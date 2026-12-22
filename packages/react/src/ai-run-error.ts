import type { AiErrorKind } from './models/ai-error-kind.model.js';

/**
 * Why a run of AI help failed, as the host tells the editor: EditorAi.run
 * rejects with one. `kind` is how the host maps its server's answer
 * (AiErrorKind):
 *
 * - `busy` (HTTP 429): the host limits its use now, by rate or by budget.
 *   `retryAfterSec`, where the server says it, is how long until it may be
 *   asked again, seconds for a rate, hours for a spending cap, a month at
 *   most: Retry stays off until then, and a line of the sheet's own says
 *   when that is.
 * - `unavailable` (HTTP 503, or no answer at all): the service failed this
 *   time, and may work again. The sheet says so, and offers Retry.
 * - `off` (HTTP 403, 501): AI help is switched off for this person, or not
 *   set up on the server. The sheet says so, and offers no Retry, which
 *   cannot help; as it closes, AI help's entries go, for as long as the
 *   host lends the same EditorAi (EditorHost.ai).
 * - `failed`: anything else (HTTP 400, say). The sheet says it went wrong,
 *   and offers Retry.
 *
 * `message` is the host's own text for the person, in their language, or
 * empty: the sheet shows it, as it is, for `busy` and `off`, and else its
 * own words. Nothing else of an error is ever shown.
 */
export class AiRunError extends Error {
  readonly kind: AiErrorKind;
  readonly retryAfterSec?: number;

  constructor(kind: AiErrorKind, message = '', options: { retryAfterSec?: number } = {}) {
    super(message);
    this.name = 'AiRunError';
    this.kind = kind;
    this.retryAfterSec = options.retryAfterSec;
  }
}
