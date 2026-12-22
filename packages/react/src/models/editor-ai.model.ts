import type { AiRequest } from './ai-request.model.js';

/**
 * AI help, as the host lends it (EditorHost.ai): its server's model, behind
 * `run`. With it, and with the host's Markdown (EditorHost.markdown), the
 * input and the answer being Markdown, the editor offers AI help on the
 * selection, or on the whole note.
 */
export interface EditorAi {
  /**
   * Runs one action (AiRequest) and resolves to the answer, as Markdown. It
   * rejects with an AiRunError to say why it could not (busy, unavailable,
   * off or failed), or with an AbortError once `request.signal` has aborted,
   * which the editor no longer waits for by then. Any other rejection reads
   * as `failed`, with Retry: an AbortError too while the signal has not
   * aborted, as a time limit of the host's own would end the run. The editor
   * shows no error's own text, and never logs the input or the answer.
   *
   * The answer is read as untrusted Markdown, as pasted Markdown is: links
   * and pictures are checked, HTML is text, and a chip (`[Name](kind:id)`)
   * is kept only if it was in the input, with the name it had there; any
   * other is its name, as text.
   */
  run(request: AiRequest): Promise<string>;
  /**
   * The longest input it takes, counted as `input.length` (UTF-16 code
   * units): a longer selection, or note, is refused before anything is sent,
   * with how long it is, and never cut. Default 8000.
   */
  maxInput?: number;
  /**
   * The languages Translate offers, as BCP 47 tags ('vi', 'en', 'ja'), each
   * named in the editor's language, passed to `run` as given. Default
   * ['vi', 'en'].
   */
  targets?: readonly string[];
}
