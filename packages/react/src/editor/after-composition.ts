import type { Editor } from '@tiptap/core';

/**
 * Runs `then` once the composition under way has ended and ProseMirror has
 * read its word in (a task later): at its compositionend, or at the first
 * change after it ended otherwise. The function returned stops waiting.
 * For a change that arrives on its own while a keyboard composes a word (an
 * Android keyboard composes each one, Telex and VNI too): made at once, it
 * would move the keyboard's place in the text under it.
 */
export function afterComposition(editor: Editor, then: () => void): () => void {
  const { dom } = editor.view;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = () => {
    if (editor.view.composing) {
      return;
    }
    stop();
    timer = setTimeout(then, 0);
  };
  const stop = () => {
    dom.removeEventListener('compositionend', ended);
    editor.off('transaction', ended);
  };
  dom.addEventListener('compositionend', ended);
  editor.on('transaction', ended);

  return () => {
    stop();
    clearTimeout(timer);
  };
}
