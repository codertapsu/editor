import type { RichEditorHandle } from './rich-editor-handle.model.js';
import type { RichEditorProps } from './rich-editor-props.model.js';

/** An editor mountEditor put in an element. */
export interface MountedEditor {
  /** The editor's handle once it is built (onReady); null before, and once destroyed. */
  readonly handle: RichEditorHandle | null;
  /** Draws the editor again with these props over the ones it has. Nothing once destroyed. */
  update(props: Partial<RichEditorProps>): void;
  /** Takes the editor out of the element. Calling it again does nothing. */
  destroy(): void;
}
