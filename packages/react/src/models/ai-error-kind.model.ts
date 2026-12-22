/**
 * Why AI help could not answer (AiRunError.kind), as the host maps its
 * server's answer:
 *
 * - `busy`: the host limits its use now, by rate or by budget (HTTP 429).
 *   The wait (AiRunError.retryAfterSec) may be seconds, for a rate, or
 *   hours, for a spending cap.
 * - `unavailable`: the service failed this time, and may work again (HTTP
 *   503), or gave no answer at all (the network).
 * - `off`: AI help is switched off for this person, or not set up on the
 *   server (HTTP 403, 501): trying again cannot help.
 * - `failed`: anything else (HTTP 400, say).
 */
export type AiErrorKind = 'busy' | 'unavailable' | 'off' | 'failed';
