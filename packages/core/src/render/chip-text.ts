import { isIsoDate } from '../dates.js';
import { shortString } from '../safety.js';

/**
 * A chip as text, the one way every reader of a document says it: docToText and its lines, Markdown
 * written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's plain
 * text (a to-do's name, a table of contents' heading), an editor's getText() and plain-text copy, the
 * words a repair keeps of a chip it cannot keep, and the editor's own chips, contents and outline.
 *
 * - A person (kind `user`, or none, as it renders) is "@" and their name: `@Ann`.
 * - A task or a note is its title alone: `Fix the build`.
 * - A day is its label, else the day itself: `15 Dec`, or `2026-12-15`.
 * - A kind an app has of its own is "@" and its label, as the editor draws it.
 *
 * A chip with no label says its id instead: "@" and the id for a person or a kind of the app's own, the
 * id alone for a task or a note, the day for a date chip. A date chip whose id is no day, with no label,
 * says nothing, and so does a chip with neither label nor id: ''. A label's runs of whitespace are one
 * space, and it is trimmed.
 *
 * `attrs` are a mention node's attributes, as stored (JSON) or as ProseMirror holds them, or any
 * object with a chip's kind, id and label.
 */
export function chipAsText(
  attrs: { readonly kind?: unknown; readonly id?: unknown; readonly label?: unknown } | null | undefined,
): string {
  const kind = attrs?.kind;
  const id = shortString(attrs?.id) ?? '';
  const label = shortString(attrs?.label)?.replace(/\s+/g, ' ') ?? '';
  if (kind === 'date') {
    return label || (isIsoDate(id) ? id : '');
  }
  if (kind === 'task' || kind === 'note') {
    return label || id;
  }
  const name = label || id;

  return name ? `@${name}` : '';
}
