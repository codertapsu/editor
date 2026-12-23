import { IMAGE_FITS, imageRadius, mediaAlign, safeMediaSrc } from '@codertapsu/editor-core';
import { keepPlace, type PlaceStorage } from '@codertapsu/editor-render';
import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';
import type { EditorView, NodeView } from '@tiptap/pm/view';

import { icon } from './islands.js';
import { onLanguageChange } from './language.js';
import { mediaRatio, MIN_MEDIA_WIDTH, sizeAttrs } from './media.js';

/** How a video fills its box (schema 2), as the read view reads it; '' for the default. */
const fit = (value: unknown): string => ((IMAGE_FITS as readonly unknown[]).includes(value) ? String(value) : '');

const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

/**
 * A picture or an uploaded video in the editor, with a handle on the edge
 * that moves to resize it by dragging: the width follows the pointer, the
 * height the media's own ratio. Media at the column's start moves its right
 * edge; aligned right (schema 2), its left edge, where the handle then is;
 * centred, both, so the width moves twice as far as the pointer.
 *
 * The handle is for a mouse or a trackpad only (CSS shows it on a fine
 * pointer, on the selected block) and hidden from assistive tech: the dock's
 * size buttons are the way there with a keyboard, a phone or a screen
 * reader. A drag dispatches nothing until it ends, then one transaction:
 * one undo step, and one update for collaborators.
 *
 * A view, not schema: wrapped around editor-core's node through
 * createSchemaExtensions' `extend`. It draws what editor-core's renderHTML
 * does, through the same helpers: schema 2's alignment, a picture's corners
 * and a video's fit too. A video's playback settings are the read view's:
 * here it keeps its controls and never plays by itself.
 *
 * Given `button`, a video also gets the button a finger selects it with
 * (its text, and its accessible name, read as the view is drawn and again
 * on a language change): a video's own controls take every touch on the
 * player, so a tap there only plays it.
 *
 * Given `storage`, a video goes on where it was stopped (keepPlace), as in
 * the read view: not one set to play by itself, over and over, or without
 * controls.
 */
export function withMediaView(
  media: AnyExtension,
  button?: () => ButtonWords,
  storage?: PlaceStorage | null,
): AnyExtension {
  return (media as TiptapNode).extend({
    addNodeView() {
      return ({ node, view, getPos }) => new MediaView(node, view, getPos, button, storage);
    },
  });
}

/** "⋯ Video"'s words: what it shows, and its accessible name. */
interface ButtonWords {
  text: string;
  label: string;
}

class MediaView implements NodeView {
  public readonly dom: HTMLElement;
  private readonly frame: HTMLElement;
  private readonly media: HTMLImageElement | HTMLVideoElement;
  // "⋯ Video", with where its words go and where they come from; null for a picture.
  private readonly more: { button: HTMLButtonElement; text: HTMLElement; words: () => ButtonWords } | null = null;
  private readonly stopLanguage: () => void = () => undefined;
  private readonly stopPlace: () => void = () => undefined;
  private drag: { pointer: number; startX: number; startWidth: number; width: number } | null = null;

  public constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    button?: () => ButtonWords,
    storage?: PlaceStorage | null,
  ) {
    this.dom = document.createElement('div');
    this.dom.className = `zre-media zre-media--${node.type.name}`;
    this.frame = document.createElement('span');
    this.frame.className = 'zre-media__frame';
    this.media = document.createElement(node.type.name === 'video' ? 'video' : 'img');
    this.media.draggable = false;
    const handle = document.createElement('span');
    handle.className = 'zre-media__handle';
    handle.setAttribute('aria-hidden', 'true');
    handle.addEventListener('pointerdown', this.onPointerDown);
    handle.addEventListener('pointermove', this.onPointerMove);
    handle.addEventListener('pointerup', this.onPointerUp);
    handle.addEventListener('pointercancel', this.onPointerCancel);
    this.frame.append(this.media, handle);
    if (button && this.media instanceof HTMLVideoElement) {
      this.more = { ...this.selectButton(), words: button };
      this.frame.append(this.more.button);
      this.sayWords();
      this.stopLanguage = onLanguageChange(view, this.sayWords);
    }
    if (storage && this.media instanceof HTMLVideoElement) {
      this.stopPlace = keepPlace(this.media, storage, () => {
        const { autoplay, loop, controls } = this.node.attrs;

        return autoplay !== true && loop !== true && controls !== false;
      });
    }
    this.dom.append(this.frame);
    this.render();
  }

  /**
   * "⋯ Video": the way a finger selects a video, whose row then opens in the
   * dock. Just above the player's top-right corner, clear of its controls,
   * which take every touch on the player: no event of a tap there reaches
   * the editor. CSS shows it on touch, in an editable editor.
   *
   * A press on it keeps the focus where it is: no caret, no keyboard, as the
   * dock's buttons. Its click selects the video. Its words come next
   * (sayWords).
   */
  private selectButton(): { button: HTMLButtonElement; text: HTMLElement } {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zre-media__more';
    button.tabIndex = -1;
    const text = document.createElement('span');
    text.setAttribute('aria-hidden', 'true');
    button.append(icon('more_horiz'), text);
    const keepFocus = (event: Event) => event.preventDefault();
    button.addEventListener('pointerdown', keepFocus);
    button.addEventListener('mousedown', keepFocus);
    button.addEventListener('click', this.onSelectClick);

    return { button, text };
  }

  /** "⋯ Video"'s words, in the editor's language: as the view is drawn, and on each language change. */
  private readonly sayWords = (): void => {
    if (!this.more) {
      return;
    }
    const { text, label } = this.more.words();
    this.more.button.setAttribute('aria-label', label);
    this.more.text.textContent = text;
  };

  private readonly onSelectClick = (event: MouseEvent): void => {
    // Handled: not a tap for SelectMediaOnTap to look into.
    event.preventDefault();
    const pos = this.getPos();
    if (pos === undefined || !this.view.editable) {
      return;
    }
    const { state } = this.view;
    if (!(state.selection instanceof NodeSelection && state.selection.from === pos)) {
      this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
    }
    this.view.focus();
  };

  private render(): void {
    const { attrs } = this.node;
    const src = safeMediaSrc(attrs['src']);
    const set = (name: string, value: string | number | null) => {
      if (value === null) {
        this.media.removeAttribute(name);
      } else if (this.media.getAttribute(name) !== String(value)) {
        this.media.setAttribute(name, String(value));
      }
    };
    // Set only when it changed: a video given its address again reloads.
    set('src', src);
    set('width', positive(attrs['width']));
    set('height', positive(attrs['height']));
    const align = mediaAlign(attrs['align']);
    this.dom.classList.toggle('zre-media--center', align === 'center');
    this.dom.classList.toggle('zre-media--right', align === 'right');
    // Through a variable: a carousel's slide keeps its own corners.
    const radius = this.media instanceof HTMLImageElement ? imageRadius(attrs['radius']) : null;
    if (radius) {
      this.dom.style.setProperty('--zre-media-radius', `${radius}px`);
    } else {
      this.dom.style.removeProperty('--zre-media-radius');
    }
    if (this.media instanceof HTMLImageElement) {
      set('alt', typeof attrs['alt'] === 'string' ? attrs['alt'] : '');
      set('title', typeof attrs['title'] === 'string' ? attrs['title'] : null);
      set('loading', 'lazy');
      set('decoding', 'async');
    } else {
      set('poster', safeMediaSrc(attrs['poster']));
      this.media.style.objectFit = fit(attrs['fit']);
      set('controls', 'true');
      set('preload', 'metadata');
      set('playsinline', 'true');
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.view.editable) {
      return;
    }
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    const width = this.media.getBoundingClientRect().width;
    this.drag = { pointer: event.pointerId, startX: event.clientX, startWidth: width, width };
    this.dom.classList.add('zre-media--resizing');
  };

  // Only the element's width while the pointer moves: no transaction.
  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.drag || event.pointerId !== this.drag.pointer) {
      return;
    }
    const column = this.dom.clientWidth || Number.POSITIVE_INFINITY;
    const align = mediaAlign(this.node.attrs['align']);
    const moved = (event.clientX - this.drag.startX) * (align === 'center' ? 2 : align === 'right' ? -1 : 1);
    const width = Math.round(this.drag.startWidth + moved);
    this.drag.width = Math.max(MIN_MEDIA_WIDTH, Math.min(width, column));
    this.media.style.width = `${this.drag.width}px`;
  };

  // The whole drag as one transaction, once it ends.
  private readonly onPointerUp = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) {
      return;
    }
    this.stop();
    const pos = this.getPos();
    if (pos === undefined || !this.view.editable || drag.width === Math.round(drag.startWidth)) {
      return;
    }
    const ratio = mediaRatio(this.view, pos, this.node);
    const { tr } = this.view.state;
    this.view.dispatch(tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, ...sizeAttrs(drag.width, ratio) }));
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (this.drag && event.pointerId === this.drag.pointer) {
      this.stop();
    }
  };

  private stop(): void {
    this.drag = null;
    this.media.style.width = '';
    this.dom.classList.remove('zre-media--resizing');
  }

  /**
   * The handle's and the button's own events stay out of ProseMirror: no
   * selection, no drag of the block. The button selects the video itself,
   * on its click; a touch on it changes nothing before then, so the page
   * stays still under the finger until the tap lands.
   */
  public stopEvent(event: Event): boolean {
    return event.target instanceof Element && Boolean(event.target.closest('.zre-media__handle, .zre-media__more'));
  }

  /** The element is this view's own: ProseMirror leaves its attributes and styles alone. */
  public ignoreMutation(): boolean {
    return true;
  }

  public update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.node = node;
    this.render();

    return true;
  }

  public destroy(): void {
    this.drag = null;
    this.stopLanguage();
    this.stopPlace();
  }
}
