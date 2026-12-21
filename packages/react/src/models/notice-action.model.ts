/**
 * A button beside a notice under the editor, such as "Discard" beside
 * "Draft restored.". It is offered only while the editor takes edits, and runs
 * inside the tap; what the notice says next is up to it (null ends it).
 * `refocus` says whether focus was in the editor, or on the button reached
 * with Tab: only then does the action give the editor focus back. A tap moves
 * no focus, so the keyboard stays as it was.
 */
export interface NoticeAction {
  label: string;
  run: (options: { refocus: boolean }) => void;
}
