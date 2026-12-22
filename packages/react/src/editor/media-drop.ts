import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { MediaDropOptions } from '../models/media-drop-options.model.js';

import { onlyNamesOf } from './file-names.js';

/**
 * The files a clipboard or a drop holds: its file list, or, where a browser
 * lists them only there, its items of kind "file".
 */
function filesIn(data: DataTransfer): File[] {
  const files = Array.from(data.files ?? []);
  if (files.length > 0) {
    return files;
  }

  return Array.from(data.items ?? []).flatMap((item) => {
    const file = item.kind === 'file' ? item.getAsFile() : null;

    return file ? [file] : [];
  });
}

/**
 * Whether a paste means the files on the clipboard rather than its text:
 * there is no text (a screenshot, a copied picture), or the text only names
 * the files, or gives their paths, with no HTML beside it (a file manager's
 * copy). Any other text is what the person means to paste.
 */
function filesWin(data: DataTransfer, files: readonly File[]): boolean {
  const types = Array.from(data.types);
  if (!types.includes('text/plain')) {
    return true;
  }

  return !types.includes('text/html') && onlyNamesOf(data.getData('text/plain'), files);
}

/** A drag that carries files from outside the page: its contents are hidden until the drop, but not their kind. */
const carriesFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes('Files');

/**
 * A drag of files over the editor that its text did not take (on its
 * toolbar, or its dock), refused there: dropped a little off the text, the
 * file would have the browser leave the page to open it. Its root calls this
 * for `dragover`, which shows the drop refused, and for `drop`, while files
 * go in. A drag the text took (its default prevented: it lets files be
 * dropped on it, and puts them in where they were) is left as it is, and so
 * is a drag of text.
 */
export function refuseFiles(event: DragEvent): void {
  if (event.dataTransfer && !event.defaultPrevented && carriesFiles(event)) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  }
}

/**
 * Files pasted into the editor or dropped on it go in as blocks, through
 * `take`: a picture for an image, a video for a video, a file block for
 * anything else. Only while the editor takes edits, and files may go in
 * (`offer`: the profile offers media, and the host uploads them); otherwise
 * ProseMirror pastes and drops as before, and files are left alone.
 *
 * A paste whose clipboard holds files and no plain text (a screenshot, a
 * copied picture), or text that only names them (a file manager's copy,
 * `filesWin`), puts the files in where the selection ends, as the "+"
 * sheet's blocks go in: nothing selected is replaced. A clipboard with
 * other text (a page, a document, a spreadsheet's cells, which may add a
 * picture of themselves) pastes its text, or its HTML, as before.
 *
 * A drop of files puts them in where they were dropped. Text dragged within
 * the editor carries no files and moves as before. While files are dragged
 * over the editor, `dragging` says so, for its root to show where they
 * would go.
 */
export const MediaDrop = Extension.create<MediaDropOptions>({
  name: 'zreMediaDrop',

  addOptions() {
    return { offer: () => false, take: () => undefined, dragging: () => undefined };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    const active = (view: EditorView) => view.editable && options.offer();

    return [
      new Plugin({
        key: new PluginKey('zreMediaDrop'),
        props: {
          handlePaste: (view, event) => {
            const data = event.clipboardData;
            if (!data || !active(view)) {
              return false;
            }
            const files = filesIn(data);
            if (files.length === 0 || !filesWin(data, files)) {
              return false;
            }
            options.take(files, view.state.selection.to);

            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            const data = event.dataTransfer;
            if (moved || !data || !active(view)) {
              return false;
            }
            const files = filesIn(data);
            const at = files.length > 0 ? view.posAtCoords({ left: event.clientX, top: event.clientY }) : null;
            if (!at) {
              return false;
            }
            options.take(files, at.pos);

            return true;
          },
        },
        view: (view) => {
          // How far into the editor's elements dragged files are: each one
          // entered counts up, each one left counts down.
          let depth = 0;
          const over = (now: boolean) => {
            if (now !== depth > 0) {
              options.dragging(now);
            }
          };
          const onEnter = (event: DragEvent) => {
            if (carriesFiles(event) && active(view)) {
              over(true);
              depth += 1;
            }
          };
          const onLeave = () => {
            if (depth > 0) {
              depth -= 1;
              if (depth === 0) {
                options.dragging(false);
              }
            }
          };
          // A drop anywhere, or a drag given up: nothing over the editor any more.
          const onEnd = () => {
            over(false);
            depth = 0;
          };
          const page = view.dom.ownerDocument;
          view.dom.addEventListener('dragenter', onEnter);
          view.dom.addEventListener('dragleave', onLeave);
          page.addEventListener('drop', onEnd, true);
          page.addEventListener('dragend', onEnd, true);

          return {
            destroy: () => {
              view.dom.removeEventListener('dragenter', onEnter);
              view.dom.removeEventListener('dragleave', onLeave);
              page.removeEventListener('drop', onEnd, true);
              page.removeEventListener('dragend', onEnd, true);
              onEnd();
            },
          };
        },
      }),
    ];
  },
});
