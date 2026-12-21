import { safeMediaSrc } from '@codertapsu/editor-core';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { ImageViewer, ViewerImage } from '@codertapsu/editor-render';
import { ENGLISH_TEXTS } from '@codertapsu/editor-render';
import type { PictureViewerOptions } from '../models/picture-viewer-options.model.js';

type OpenImageViewer = typeof import('@codertapsu/editor-render/image-viewer').openImageViewer;

/** A picture as the viewer shows it, and where it starts in the document. */
type Picture = ViewerImage & { pos: number };

/**
 * editor-render's picture viewer, loaded on the first picture opened: most
 * editing opens none, so it stays out of the editor's first load. Named for
 * webpack, as the highlighter is, so that a page importing it under the same
 * name shares one chunk. One that fails to load (offline, say) is asked for
 * again on the next press.
 */
let loading: Promise<OpenImageViewer> | null = null;

function loadViewer(): Promise<OpenImageViewer> {
  loading ??= import(/* webpackChunkName: "image-viewer" */ '@codertapsu/editor-render/image-viewer').then(
    (module) => module.openImageViewer,
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );

  return loading;
}

/**
 * Every picture of the document, in order, a carousel's slides among them:
 * the ones the read view draws, so the ones its viewer shows. A picture whose
 * address may not be loaded (safeMediaSrc) is drawn without one in both, and
 * is left out.
 */
function documentPictures(doc: ProseMirrorNode): Picture[] {
  const found: Picture[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'image') {
      const src = safeMediaSrc(node.attrs['src']);
      if (src) {
        found.push({ pos, src, alt: typeof node.attrs['alt'] === 'string' ? node.attrs['alt'] : null });
      }
    }

    // A picture is a block of its own: none is inside a line of text.
    return !node.isTextblock;
  });

  return found;
}

/** The picture's element in the editor: the image its view (MediaView) draws in its frame. */
function pictureElement(view: EditorView, pos: number): HTMLImageElement | null {
  const dom = view.nodeDOM(pos);
  const image = dom instanceof Element ? (dom.matches('img') ? dom : dom.querySelector('img')) : null;

  return image instanceof HTMLImageElement ? image : null;
}

/**
 * One editor's pictures, and the viewer open over them. Kept with the
 * editor's view rather than its plugin's view, which ProseMirror builds
 * again whenever a plugin comes or goes (a menu's), so an open viewer stays
 * open through that.
 */
class EditorPictures {
  private viewer: ImageViewer | null = null;
  private opening = false;

  public constructor(
    private readonly view: EditorView,
    private readonly options: PictureViewerOptions,
  ) {}

  /**
   * Opens the viewer on the picture at `pos`, with every picture of the
   * document; nothing for anything else. Focus goes back to the picture as
   * it closes (closed()).
   */
  public open(pos: number): void {
    const pictures = documentPictures(this.view.state.doc);
    const index = pictures.findIndex((picture) => picture.pos === pos);
    const opener = index < 0 ? null : pictureElement(this.view, pos);
    if (opener) {
      this.show(pictures, index, opener);
    }
  }

  /** The editor is gone: an open viewer closes with it. */
  public end(): void {
    this.viewer?.close();
  }

  /**
   * The viewer, once its code has loaded: in the editor's language, with an
   * entry in the history that Back takes away, as in the read view. Nothing
   * opens if the picture went meanwhile (with the editor, say), and a second
   * press while it loads opens no second viewer.
   */
  private show(pictures: readonly Picture[], index: number, opener: HTMLImageElement): void {
    if (this.opening) {
      return;
    }
    this.opening = true;
    void loadViewer().then(
      (openImageViewer) => {
        this.opening = false;
        if (!opener.isConnected) {
          return;
        }
        this.viewer = openImageViewer(
          pictures.map(({ src, alt }) => ({ src, alt })),
          index,
          { texts: this.options.texts(), history: true, opener, onClose: () => this.closed() },
        );
      },
      () => {
        // Nothing opens, and the next press asks for the viewer again.
        this.opening = false;
      },
    );
  }

  /**
   * The viewer closed, and gave focus back to its picture. In an editor that
   * takes edits a picture cannot hold focus, only the editor can: the editor
   * takes it then, the picture still selected.
   */
  private closed(): void {
    this.viewer = null;
    if (this.view.editable) {
      this.view.focus();
    }
  }
}

/** Each editor's pictures, by its view. */
const editors = new WeakMap<EditorView, EditorPictures>();

/**
 * Opens the picture at `pos` full screen in editor-render's picture viewer,
 * with every picture of the document (the dock's View, for the selected
 * picture). Nothing for anything else, or in an editor without PictureViewer.
 */
export function viewPicture(view: EditorView, pos: number): void {
  editors.get(view)?.open(pos);
}

/**
 * The document's pictures in the picture viewer: the dock's View opens the
 * selected one (viewPicture). The viewer's code loads on the first picture
 * opened.
 */
export const PictureViewer = Extension.create<PictureViewerOptions>({
  name: 'zrePictureViewer',

  addOptions() {
    return { texts: () => ENGLISH_TEXTS };
  },

  addProseMirrorPlugins() {
    const { options } = this;

    return [
      new Plugin({
        key: new PluginKey('zrePictureViewer'),
        view: (view) => {
          const pictures = editors.get(view) ?? new EditorPictures(view, options);
          editors.set(view, pictures);

          return {
            // Built again when another plugin comes or goes: only the editor's own end closes the viewer.
            destroy: () =>
              queueMicrotask(() => {
                if (view.isDestroyed) {
                  pictures.end();
                  editors.delete(view);
                }
              }),
          };
        },
      }),
    ];
  },
});
