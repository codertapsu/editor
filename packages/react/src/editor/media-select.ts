import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';

const MEDIA = new Set(['image', 'video', 'file', 'tableOfContents', 'embed', 'horizontalRule']);

/**
 * A tap on a picture, a video, a file, a table of contents, an embed's card
 * or a divider selects it, as a click does with a mouse, so its row (the
 * dock's options) is there on a phone too. A click something inside already handled (a table of
 * contents' entry, which moves the caret to its heading) is left alone:
 * ProseMirror hands plugins every click, a node view's own included.
 *
 * ProseMirror leaves a touch to the browser: it ignores the mouse events a
 * tap sends after it. A browser cannot select an element the user cannot
 * edit, so its tap only puts the caret next to the media. The click that
 * follows a tap (as a pointer's) selects the media block here instead. A
 * click already selected by ProseMirror (a mouse) changes nothing, a
 * shift-click (extending a selection) is left to ProseMirror, and a
 * read-only editor selects nothing. A video's own controls still play it.
 */
export const SelectMediaOnTap = Extension.create({
  name: 'zreSelectMediaOnTap',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('zreSelectMediaOnTap'),
        props: {
          handleDOMEvents: {
            click: (view, event) => {
              const target = event.target instanceof Element ? event.target : null;
              // The block's own element: a picture's or a video's frame (MediaView), a file's
              // link, or the box a sound file has around it and its player (AudioFileView), a
              // table of contents' box (ContentsView), an embed's card (EmbedFacade, whose play
              // button marks its click handled), a divider's line (its tap area).
              const dom =
                target?.closest('.zre-audio') ??
                target?.closest('.zre-media, a[data-type="file"], .zre-contents, .zre-embed, hr');
              if (
                event.defaultPrevented ||
                event.shiftKey ||
                !view.editable ||
                !dom ||
                !view.dom.contains(dom) ||
                // A sound's player is its own: a press on it plays, or moves in it.
                target?.closest('.zre-media__handle, audio')
              ) {
                return false;
              }
              let at = -1;
              view.state.doc.descendants((node, pos) => {
                if (at < 0 && MEDIA.has(node.type.name) && view.nodeDOM(pos) === dom) {
                  at = pos;
                }

                return at < 0;
              });
              if (at < 0) {
                return false;
              }
              const { selection } = view.state;
              if (!(selection instanceof NodeSelection && selection.from === at)) {
                view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at)));
              }
              view.focus();
              // A file's link opens nothing in the editor; a video's controls go on.
              if (dom.matches('a[data-type="file"]')) {
                event.preventDefault();
              }

              return true;
            },
          },
        },
      }),
    ];
  },
});
