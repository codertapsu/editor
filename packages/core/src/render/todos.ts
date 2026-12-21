import { toValidDoc } from '../convert/sanitize.js';
import { docJson, type RenderableDoc } from './html.js';
import { chipsIn, type DocMention } from './mentions.js';
import { lineText } from './text.js';

/** A to-do item, as its own line reads. */
export interface DocTodo {
  /** The line as docToText reads it: chips as `@Label`, hard breaks as line breaks, trimmed. */
  text: string;
  /** Ticked: only a `checked` of `true` is. */
  checked: boolean;
  /** The days of the date chips on the line, `YYYY-MM-DD`, in order, each once. */
  dates: string[];
  /** The other chips on the line, in order, each kind and id once. */
  mentions: DocMention[];
}

/**
 * Every to-do item in the document, in document order, wherever it sits: in a list, a quote, a
 * callout, a section, a table, a tab or a step. An item nested under another is an entry of its
 * own. Each is read from its own line, its first text block, so what is nested under it or follows
 * that line is not part of it. Read from the document as it renders, after the schema's repairs;
 * a chip needs an id, and a date chip a real day (as in docMentions).
 */
export function docTodos(input: RenderableDoc): DocTodo[] {
  const { doc } = toValidDoc(docJson(input));
  const todos: DocTodo[] = [];

  doc.descendants((node) => {
    if (node.type.name !== 'taskItem') {
      return;
    }
    const line = node.firstChild?.isTextblock ? node.firstChild : null;
    const chips = line ? chipsIn(line) : [];
    todos.push({
      text: line ? lineText(line) : '',
      checked: node.attrs['checked'] === true,
      dates: chips.filter((chip) => chip.kind === 'date').map((chip) => chip.id),
      mentions: chips.filter((chip) => chip.kind !== 'date'),
    });
    // On into the item: the items nested under it come next.
  });
  return todos;
}
