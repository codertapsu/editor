import type { TodoChip } from './todo-chip.model.js';

/**
 * A to-do item as a to-do action is given it (TodoAction.run): its own line,
 * the first paragraph of the item, without the items nested under it.
 */
export interface TodoLine {
  /**
   * The to-do's own line as text, chips said as editor-core's chipAsText
   * says them: "Gọi @Mai Võ về hợp đồng trước Thứ 6, 25/12/2026". It is the
   * text editor-core's docTodos gives for the item: trimmed, with a line
   * break where the line has one, and never without its chips.
   */
  text: string;
  /** The chips on that line, in order, as stored: a person's kind is 'user' when it has none. */
  chips: readonly TodoChip[];
  /** Whether the to-do is ticked. */
  checked: boolean;
}
