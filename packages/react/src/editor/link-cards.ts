import type { LinkPreviews } from '@codertapsu/editor-render';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';

/** What draws the cards of one editor (draw-link-cards). */
export interface LinkCardDrawer {
  /** The cards over a document, as far as their pages have said what they are. */
  over(doc: ProseMirrorNode): DecorationSet;
  /** The document changed: whether it holds a page nobody asked about yet. */
  changed(): void;
  destroy(): void;
}

interface LinkCardsOptions {
  /** What says what a page is (EditorHost.linkPreview): none, and a link is a link. */
  preview: () => LinkPreviews | undefined;
}

/** How long after a change the text is looked through for a first link that may be a card. */
const LOOK_AFTER = 500;

type DrawingCode = typeof import('./draw-link-cards.js');

/** What draws the cards, its own chunk: loaded by the first link that may be one. A load that failed is asked for again. */
let drawing: Promise<DrawingCode> | null = null;
function loadDrawing(): Promise<DrawingCode> {
  drawing ??= import(/* webpackChunkName: "editor-link-cards" */ './draw-link-cards.js').catch((error: unknown) => {
    drawing = null;
    throw error;
  });

  return drawing;
}

/** Whether some line is a link with little beside it: a first, cheap look for what may be a card. */
function mayHoldCard(doc: ProseMirrorNode): boolean {
  let found = false;
  doc.descendants((node) => {
    found ||=
      node.isTextblock &&
      node.childCount < 4 &&
      node.children.some(({ marks }) => marks.some(({ type }) => type.name === 'link'));

    return !found && !node.isTextblock;
  });

  return found;
}

/**
 * A link that stands alone on its line, as its own address, is drawn as a
 * card, as the read view draws it: under the address, which stays there to be
 * edited. The card is drawn by the stylesheet, from attributes on the line:
 * no element of its own is in the text, where a phone's keyboard, Backspace
 * after it or a copy would trip over it, and nothing of it is stored.
 *
 * Only this much is in the first load, with the plugin, which ProseMirror
 * takes only as the editor is made (UploadCards says why); what asks for the
 * pages and draws comes with the first link that may be a card.
 */
export const LinkCards = Extension.create<LinkCardsOptions>({
  name: 'zreLinkCards',

  addOptions() {
    return { preview: () => undefined };
  },

  addProseMirrorPlugins() {
    const { preview } = this.options;
    let drawer: LinkCardDrawer | null = null;

    return [
      new Plugin({
        key: new PluginKey('zreLinkCards'),
        props: { decorations: ({ doc }) => drawer?.over(doc) },
        view: (view) => {
          let gone = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const look = (): void => {
            const ask = preview();
            if (gone || !ask || !mayHoldCard(view.state.doc)) {
              return;
            }
            loadDrawing().then(
              (code) => {
                if (!gone && !drawer) {
                  drawer = code.drawLinkCards(view, ask);
                }
              },
              () => undefined,
            );
          };
          const changed = (): void => {
            if (drawer) {
              drawer.changed();
            } else {
              clearTimeout(timer);
              timer = setTimeout(look, LOOK_AFTER);
            }
          };
          changed();

          return {
            update: (_view, before) => {
              if (before.doc !== view.state.doc) {
                changed();
              }
            },
            destroy: () => {
              gone = true;
              clearTimeout(timer);
              drawer?.destroy();
              drawer = null;
            },
          };
        },
      }),
    ];
  },
});
