/**
 * A draft offered beside other words (RichEditorProps.draft): it stands until
 * it is answered. `restore` puts the draft in place of what the editor holds,
 * as an edit Undo takes back; `discard` lets the draft go.
 */
export interface DraftOffer {
  restore: (options: { refocus: boolean }) => void;
  discard: () => void;
}
