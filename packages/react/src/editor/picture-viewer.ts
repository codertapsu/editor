import { safeMediaSrc } from '@codertapsu/editor-core';
import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { ImageViewer, ViewerImage } from '@codertapsu/editor-render';
import { ENGLISH_TEXTS, fill } from '@codertapsu/editor-render';
import type { PictureViewerOptions } from '../models/picture-viewer-options.model.js';

import { setAttr } from './islands.js';

type OpenImageViewer = typeof import('@codertapsu/editor-render/image-viewer').openImageViewer;

/** A picture as the viewer shows it, and where it starts in the document. */
type Picture = ViewerImage & { pos: number };

/** How far a pointer may move between its press and its click and still tap a picture, not swipe a carousel: the read view's. */
const TAP_SLOP = 10;

/** What makes a picture a button while the editor takes no edits, and comes off once it takes edits again. */
const WIRED = ['tabindex', 'role', 'aria-haspopup', 'aria-label'] as const;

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

/** How far the carousel a picture is a slide of has scrolled; 0 for a picture on its own. */
const scrolled = (image: HTMLImageElement): number =>
  image.closest<HTMLElement>('div[data-type="carousel"]')?.scrollLeft ?? 0;

/**
 * One editor's pictures: the viewer open over them, and, while the editor
 * takes no edits, each picture wired as a button that opens it. Kept with
 * the editor's view rather than its plugin's view, which ProseMirror builds
 * again whenever a plugin comes or goes (a menu's), so an open viewer stays
 * open through that.
 */
class EditorPictures {
  private viewer: ImageViewer | null = null;
  private opening = false;
  /** The pictures wired as buttons; none while the editor takes edits. */
  private wired: HTMLImageElement[] = [];
  /** Where the last press on a picture went down, and how far its carousel had scrolled then. */
  private pressed: { x: number; y: number; scroll: number } | null = null;
  /** The picture Space went down on: it opens as Space comes up, as a button does. */
  private spaced: HTMLImageElement | null = null;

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

  /**
   * The pictures wired while the editor takes no edits, unwired once it
   * takes edits: after every update, since the elements a picture is drawn
   * with can be drawn anew with no change to the document (a view's node
   * views set again), and the words with the language (languageChanged).
   * Only what differs is written.
   */
  public update(): void {
    if (this.view.editable) {
      this.unwire();
    } else {
      this.wire();
    }
  }

  /** A press on a wired picture: where it went down, which tells a tap from a swipe. */
  public pointerDown(event: PointerEvent): void {
    const image = this.wiredAt(event.target);
    this.pressed = image ? { x: event.clientX, y: event.clientY, scroll: scrolled(image) } : null;
  }

  /**
   * A tap or a click on a wired picture opens it, unless it ended a swipe:
   * its pointer moved from where it went down, or its carousel scrolled.
   */
  public click(event: MouseEvent): boolean {
    const image = this.wiredAt(event.target);
    if (!image) {
      return false;
    }
    const pressed = this.pressed;
    this.pressed = null;
    const swiped =
      pressed !== null &&
      (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > TAP_SLOP ||
        Math.abs(scrolled(image) - pressed.scroll) > 1);
    if (!swiped) {
      this.openWired(image);
    }

    return true;
  }

  /** Enter opens a focused picture at once; Space as it comes up, as on a button, and never scrolls the page. */
  public keyDown(event: KeyboardEvent): boolean {
    const image = this.wiredAt(event.target);
    if (image && event.key === 'Enter' && !event.repeat) {
      event.preventDefault();
      this.openWired(image);

      return true;
    }
    if (image && event.key === ' ') {
      event.preventDefault();
      this.spaced = image;

      return true;
    }

    return false;
  }

  public keyUp(event: KeyboardEvent): boolean {
    const image = this.wiredAt(event.target);
    if (!image || event.key !== ' ' || this.spaced !== image) {
      return false;
    }
    this.spaced = null;
    this.openWired(image);

    return true;
  }

  /** The editor is gone: an open viewer closes with it. */
  public end(): void {
    this.viewer?.close();
  }

  /**
   * Each picture a button that opens it, which Tab reaches, as in the read
   * view: named by its description, or without one by its place ("Picture
   * 2 of 5").
   */
  private wire(): void {
    const texts = this.options.texts();
    const pictures = documentPictures(this.view.state.doc);
    const images = pictures.map(({ pos }) => pictureElement(this.view, pos));
    this.wired
      .filter((image) => !images.includes(image))
      .forEach((image) => WIRED.forEach((name) => image.removeAttribute(name)));
    this.wired = [];
    images.forEach((image, index) => {
      if (!image) {
        return;
      }
      setAttr(image, 'tabindex', '0');
      setAttr(image, 'role', 'button');
      setAttr(image, 'aria-haspopup', 'dialog');
      if (pictures[index]?.alt?.trim()) {
        image.removeAttribute('aria-label');
      } else {
        setAttr(image, 'aria-label', fill(texts.viewerCount, { current: index + 1, total: pictures.length }));
      }
      this.wired.push(image);
    });
  }

  private unwire(): void {
    this.wired.forEach((image) => WIRED.forEach((name) => image.removeAttribute(name)));
    this.wired = [];
  }

  /** The wired picture an event is on; none while the editor takes edits (unwire()), where a click selects a picture. */
  private wiredAt(target: EventTarget | null): HTMLImageElement | null {
    return target instanceof HTMLImageElement && this.wired.includes(target) ? target : null;
  }

  private openWired(image: HTMLImageElement): void {
    const pictures = documentPictures(this.view.state.doc);
    const index = pictures.findIndex(({ pos }) => pictureElement(this.view, pos) === image);
    if (index >= 0) {
      this.show(pictures, index, image);
    }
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
 * The document's pictures in the picture viewer. While the editor takes no
 * edits (read-only, or a note before its first sync), a tap or a click on a
 * picture opens it, as in the read view, as do Enter and Space on a picture
 * Tab reached: a press that ends a swipe opens nothing. While it takes edits
 * a click selects a picture, as ever, and the dock's View opens the selected
 * one (viewPicture). The viewer's code loads on the first picture opened.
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
          pictures.update();

          return {
            update: () => pictures.update(),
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
        props: {
          handleDOMEvents: {
            pointerdown: (view, event) => {
              editors.get(view)?.pointerDown(event);

              return false;
            },
            click: (view, event) => editors.get(view)?.click(event) ?? false,
            keydown: (view, event) => editors.get(view)?.keyDown(event) ?? false,
            keyup: (view, event) => editors.get(view)?.keyUp(event) ?? false,
          },
        },
      }),
    ];
  },
});
