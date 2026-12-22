import type { TodoChip } from './todo-chip.model.js';
import type { TodoLine } from './todo-line.model.js';

/**
 * Something the host does with a to-do (EditorHost.todoActions): make it a
 * task, remind someone of it, send it on. Each is a button with its label,
 * offered while the editor takes edits: in the dock's text row while the
 * caret is in a to-do item, and on a note with a mouse in the toolbar over
 * a selection that lies within one. The editor asks nothing else of it.
 */
export interface TodoAction {
  /** Tells the host's actions apart: the one running for a to-do shows it is working. */
  id: string;
  /** The button's words, in the host's language: "Tạo việc", "Create task". */
  label: string;
  /** One of the editor's icon names; a default when it is not one. */
  icon?: string;
  /**
   * Called inside the tap itself (synchronously), so a host may open its
   * own sheet or window there. Resolves to a chip to add to the to-do's
   * line, or to nothing. Rejects with AbortError when the person cancelled
   * in the host's own UI. What calls it loads as the buttons first show in
   * a to-do; a tap before it is in calls nothing, and the notice asks to
   * try again in a moment.
   *
   * While it runs, its button shows it is working, and no action starts
   * again for that to-do. A chip it resolves to goes at the end of the
   * to-do's own line, after a space, as one step that Undo takes back
   * alone, wherever the to-do went meanwhile (lines typed above it, a
   * collaborator's change); the caret stays where it is. Where the to-do is
   * gone by then, or the editor no longer takes edits, it is not added, and
   * a notice says the action was done but its link could not be added. An
   * AbortError says nothing; any other rejection says the action failed,
   * with its label, never with the error's own words.
   */
  run(todo: TodoLine): Promise<TodoChip | void>;
}
