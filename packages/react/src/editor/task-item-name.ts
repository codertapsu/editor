import type { AnyExtension, JSONContent, Node as TiptapNode } from '@tiptap/core';
import type { TaskItemOptions } from '@tiptap/extension-list';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { todoName } from '@codertapsu/editor-render';
import { setAttr } from './islands.js';
import { onLanguageChange } from './language.js';

/**
 * A to-do's checkbox named by the item's own line, as the read view names its
 * box (todoName), and `empty` where that line is: Tiptap's default named it in
 * English by everything in the item, its sub-to-dos run together, and said it
 * twice. Its state is the checkbox's own to say.
 *
 * - The name: Tiptap's `a11y.checkboxLabel`, which its view asks again as it
 *   draws the item and on each change in it (ProseMirror hands the view every
 *   new node: an edit here, a collaborator's, an undo). `configure` merges
 *   into editor-core's options, so `nested` stays as it is, and the schema.
 * - A language change, which changes no node: the name is said again from the
 *   node last drawn (onLanguageChange). The label and its box are the view's
 *   own, so that is no edit for ProseMirror to read (ignoreMutation).
 * - Said once: Tiptap writes the name into a visually hidden span in the label
 *   as well, read as text of its own. It goes before ProseMirror attaches the
 *   view, so there is no mutation to read; an island with no text in it gives
 *   a browser's own edit next to it (Android's Backspace) nothing to carry
 *   into the note. Tiptap keeps writing to that span, out of the page.
 *
 * Whether it is ticked is the document's to say, or its task's, where it was
 * made one (own-todos): drawn on the item from outside its view, which is no
 * edit to read either.
 */
export function withTaskItemName(taskItem: AnyExtension, empty: () => string): AnyExtension {
  const nameOf = (node: ProseMirrorNode): string =>
    todoName(node.firstChild?.toJSON() as JSONContent | undefined) || empty();

  return (taskItem as TiptapNode<TaskItemOptions>).configure({ a11y: { checkboxLabel: nameOf } }).extend({
    addNodeView() {
      const draw = this.parent?.();
      if (!draw) {
        return null;
      }

      return (props) => {
        const view = draw(props);
        const label = (view.dom as HTMLElement).querySelector<HTMLLabelElement>(':scope > label');
        const box = label?.querySelector<HTMLInputElement>(':scope > input');
        if (!label || !box) {
          return view;
        }
        label.querySelectorAll(':scope > :not(input)').forEach((copy) => copy.remove());
        let drawn = props.node;
        const stopLanguage = onLanguageChange(props.view, () => setAttr(box, 'aria-label', nameOf(drawn)));

        return {
          ...view,
          update: (node, decorations, innerDecorations) => {
            const kept = view.update?.(node, decorations, innerDecorations) ?? false;
            if (kept) {
              drawn = node;
            }
            return kept;
          },
          ignoreMutation: (mutation) =>
            (mutation.type !== 'selection' && label.contains(mutation.target)) ||
            (mutation.type === 'attributes' && mutation.target === view.dom) ||
            (view.ignoreMutation?.(mutation) ?? false),
          destroy: () => {
            view.destroy?.();
            stopLanguage();
          },
        };
      };
    },
  });
}
