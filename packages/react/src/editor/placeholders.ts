import { isNodeEmpty } from '@tiptap/core';
import { Placeholder } from '@tiptap/extensions';
import { Plugin } from '@tiptap/pm/state';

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
 * Marks the editor's own element while all of its text is empty
 * (`data-empty`), from the text as it is now: the note's own words show only
 * then. Tiptap's `is-editor-empty` asks the editor instead, which still holds
 * the text from before the change: a text emptied at one go, as a sent
 * comment is, would show none until the caret moved.
 */
const emptyText = new Plugin({
  props: { attributes: ({ doc }): Record<string, string> => (isNodeEmpty(doc) ? { 'data-empty': '' } : {}) },
});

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
  return Placeholder.extend({
    addProseMirrorPlugins() {
      return [...(this.parent?.() ?? []), emptyText];
    },
  }).configure({
    includeChildren: true,
    // Worked out whether or not the editor takes edits, and shown only while it
    // does (editor.scss). Tiptap works them out as the editor is made, then as
    // the document or the selection changes, never as the editor opens: one
    // made before it takes edits (`ready`, `readOnly`) would show none until
    // something was typed.
    showOnlyWhenEditable: false,
    placeholder: ({ node }) => words()[wordsFor(node.type.name)],
  });
}
