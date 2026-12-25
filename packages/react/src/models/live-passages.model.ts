import type { EditorState } from '@tiptap/pm/state';

/**
 * How a shared document keeps places in itself, so that they move with the
 * text whoever edits it: what collaborationExtensions puts in the editor's
 * storage (`zreLivePassages`), which an editor of its own document has not.
 */
export interface LivePassages {
  /** A passage as the shared document keeps it, in printable ASCII; null where it cannot. */
  keep: (state: EditorState, from: number, to: number) => string | null;
  /** Where it is now; null where it is gone, or was kept of another document. */
  find: (state: EditorState, mark: string) => { from: number; to: number } | null;
}
