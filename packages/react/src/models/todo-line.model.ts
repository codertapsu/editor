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
  /**
   * The line in order, its words and its chips: ['Gọi ', chip, ' trước ',
   * chip]. For a host that puts what a chip says in a field of its own, and
   * so names the task without it: a day at the end, say, which is when it is
   * due. The words are as typed, spaces at both ends included, in one string
   * between two chips whatever their marks; none is empty.
   */
  parts: readonly (string | TodoChip)[];
  /** Whether the to-do is ticked. */
  checked: boolean;
}
