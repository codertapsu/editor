import type { EditorTemplate } from './editor-template.model.js';

/**
 * The templates the host offers (EditorHost.templates), in the "+" sheet's
 * Templates and the "/" menu's Template, on the surfaces that offer them
 * (ProfileTools.templates): the editor lists them, shows the one picked
 * read-only, and puts it in. The host keeps them, on its server say; the
 * editor keeps none itself, and asks for the list each time the sheet
 * opens.
 */
export interface EditorTemplates {
  /**
   * The templates to offer, in the order to show them. It may fail: the
   * editor says so, and offers to try again. The sheet closed, the editor
   * no longer needs the answer, and aborts the request through `signal`:
   * reject with an AbortError then.
   */
  list(options: { signal: AbortSignal }): Promise<readonly EditorTemplate[]>;
}
