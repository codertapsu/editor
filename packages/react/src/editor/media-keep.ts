import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';

/** What a tap selects whole: a picture's or a video's frame (MediaView), a file's link, a table of contents' box, an embed's card, a divider. */
const MEDIA_ELEMENT = '.zre-media, a[data-type="file"], .zre-contents, .zre-embed, hr';

/**
 * The blocks typing must never replace once selected: media, an embed, a
 * divider, a table of contents, and a carousel selected whole (a second
 * Cmd-click; no key selects it whole: carouselDelete).
 */
const KEPT: ReadonlySet<string> = new Set([
  'image',
  'video',
  'file',
  'embed',
  'horizontalRule',
  'tableOfContents',
  'carousel',
]);

/** The selected block typing must not replace, and where it starts; null otherwise. */
function selectedKept(state: EditorState): { node: ProseMirrorNode; pos: number } | null {
  const { selection } = state;

  return selection instanceof NodeSelection && KEPT.has(selection.node.type.name)
    ? { node: selection.node, pos: selection.from }
    : null;
}

/**
 * A caret on a line of its own just after the selected media: an empty
 * paragraph there, else a new one. Null when no media is selected, or no
 * paragraph can go after it.
 */
function caretAfterMedia(state: EditorState): Transaction | null {
  const media = selectedKept(state);
  const paragraph = state.schema.nodes['paragraph'];
  if (!media || !paragraph) {
    return null;
  }
  const after = media.pos + media.node.nodeSize;
  const $after = state.doc.resolve(after);
  const next = $after.nodeAfter;
  if (next?.type === paragraph && next.content.size === 0) {
    return state.tr.setSelection(TextSelection.create(state.doc, after + 1)).scrollIntoView();
  }
  if (!$after.parent.canReplaceWith($after.index(), $after.index(), paragraph)) {
    return null;
  }
  const tr = state.tr.insert(after, paragraph.create());

  return tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
}

/**
 * A key that types: a character, or a keyboard composing a word (an IME's
 * key arrives as "Process" or "Unidentified", key code 229). Not one that
 * moves, deletes or runs a shortcut.
 */
const typesText = (event: KeyboardEvent): boolean =>
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  (event.key.length === 1 || event.key === 'Process' || event.key === 'Unidentified' || event.keyCode === 229);

/**
 * A selected picture, video, file, embed, divider, table of contents or
 * whole carousel is never replaced by typing. With one selected (a tap on a phone, a click), ProseMirror would
 * replace it with the next letter typed, or delete it as a keyboard starts
 * a word.
 *
 * - The editor asks for no keyboard while media is selected (inputmode
 *   none): on a phone the tap that selects it leaves the keyboard down,
 *   with the editor focused and the dock's media row there. A touch on the
 *   media sets this before the browser decides on the keyboard, and a touch
 *   on text clears it, so the keyboard comes back with that tap.
 * - A key that types moves the caret to a line of its own just after the
 *   media first, on keydown: before the browser inserts the character or a
 *   keyboard starts a word (Telex, Gboard), so the word starts there whole.
 *   Text that comes with no keydown is caught as it is inserted, and a
 *   word as it starts (compositionstart, before ProseMirror deletes the
 *   selection for it); moving the caret that late can cost the word its
 *   first letter, but never the media.
 *
 * Backspace and Delete still delete the media: that is meant, and the row
 * has Delete too.
 */
export const KeepSelectedMedia = Extension.create({
  name: 'zreKeepSelectedMedia',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreKeepSelectedMedia'),
        props: {
          attributes: (state): Record<string, string> => (selectedKept(state) ? { inputmode: 'none' } : {}),
          // Each only in an editable view: a read-only one writes nothing, not even a line.
          handleKeyDown: (view, event) => {
            if (view.editable && typesText(event)) {
              const tr = caretAfterMedia(view.state);
              if (tr) {
                view.dispatch(tr);
              }
            }

            // The key goes on, at the new caret.
            return false;
          },
          handleTextInput: (view, _from, _to, text) => {
            const tr = view.editable ? caretAfterMedia(view.state) : null;
            if (!tr) {
              return false;
            }
            view.dispatch(tr.insertText(text));

            return true;
          },
          handleDOMEvents: {
            compositionstart: (view) => {
              const tr = view.editable ? caretAfterMedia(view.state) : null;
              if (tr) {
                view.dispatch(tr);
              }

              // The word goes on, from the new caret.
              return false;
            },
            touchstart: (view, event) => {
              const onMedia = event.target instanceof Element && Boolean(event.target.closest(MEDIA_ELEMENT));
              if (!onMedia) {
                view.dom.removeAttribute('inputmode');
              } else if (view.editable) {
                view.dom.setAttribute('inputmode', 'none');
              }

              return false;
            },
          },
        },
      }),
    ];
  },
});
