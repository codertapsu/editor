/**
 * A chip as a to-do action sees it (TodoLine.chips) and gives one back
 * (TodoAction.run): its kind ('user' for a person, 'task', 'note', 'date', or
 * one of the host's own), the id it stores and the label it stores. One
 * given back goes in as any chip of its kind and id does: a task's shows
 * what the host's references say of it now, and a person's "@" and the
 * label.
 */
export interface TodoChip {
  kind: string;
  id: string;
  label: string;
}
