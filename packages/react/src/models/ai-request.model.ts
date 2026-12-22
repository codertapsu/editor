import type { AiAction } from './ai-action.model.js';

/**
 * One run of AI help (EditorAi.run), made when the person taps an action in
 * its sheet, never before: what to do, with what, in which language.
 */
export interface AiRequest {
  action: AiAction;
  /**
   * What it works on, as Markdown: the selection, or the whole note without
   * one, as editor-core's docToMarkdown writes it, chips as links
   * (`[Mai Võ](user:mai)`). At most EditorAi.maxInput characters, counted as
   * `input.length`: the editor sends nothing longer, and never a part of it.
   * Never blank: with no character but white space, nothing is sent.
   */
  input: string;
  /** The editor's language (EditorI18n.locale): 'vi' for Vietnamese, 'en' for any other. */
  locale: 'vi' | 'en';
  /** Translate's target, one of EditorAi.targets as given; only with the `translate` action. */
  target?: string;
  /**
   * Aborted when the person no longer waits for the answer: Cancel, or the
   * sheet closed. The run then rejects with an AbortError, which the editor
   * lets be, and should stop what it asked of its server.
   */
  signal: AbortSignal;
}
