/**
 * The read view's icon for a chip of `kind`, by its name in _icon-masks.scss:
 * a task's, a note's, an event's, a project's, a drawing's or a day's, as the
 * editor draws them. Null for a person,
 * whose chip shows "@" instead, and for a kind the read view does not know,
 * drawn as a person's was. A kind is read from the document, so it is matched
 * here, never looked up: there "constructor" is a string like any other.
 */
export function chipIcon(kind: unknown): string | null {
  switch (kind) {
    case 'task':
      return 'task-alt';
    case 'note':
      return 'description';
    case 'event':
      return 'event-note';
    case 'project':
      return 'folder';
    case 'drawing':
      return 'draw';
    case 'date':
      return 'event';
    default:
      return null;
  }
}
