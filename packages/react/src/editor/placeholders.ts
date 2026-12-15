import { Placeholder } from '@tiptap/extensions';

/** The words each empty title shows, and the note's own. */
interface PlaceholderWords {
  stepTitle: string;
  detailsTitle: string;
  empty: string;
}

/** Which words a node shows while empty: a step's title, a section's, or the note's own. */
const wordsFor = (type: string): keyof PlaceholderWords =>
  type === 'stepTitle' ? 'stepTitle' : type === 'detailsSummary' ? 'detailsTitle' : 'empty';

/**
 * The editor's placeholders: a step's or a section's empty title says what
 * goes there, while the caret is in it; the note's own text shows only while
 * the whole editor is empty. An untitled tab's name is TabsView's, in an
 * attribute of its own.
 *
 * Worked out from the node alone, never from the editor: while this plugin
 * works its decorations out, the editor still holds the document before the
 * change, where a position in the new one can point past the end. A throw
 * there drops a collaborator's change from this editor only, and its next
 * transaction, a caret move would do, writes the stale document back over
 * the shared one: the change is gone for everyone (tabs-collab.spec.ts).
 */
export function placeholders(words: () => PlaceholderWords) {
  return Placeholder.configure({
    includeChildren: true,
    placeholder: ({ node }) => words()[wordsFor(node.type.name)],
  });
}
