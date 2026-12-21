import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import { DOMSerializer, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView, NodeView, ViewMutationRecord } from '@tiptap/pm/view';

import { fill } from '@codertapsu/editor-render';
import type { SliderViewOptions } from '../models/slider-view-options.model.js';

import { icon, islandButton, setAttr, setHidden, setText } from './islands.js';
import { onLanguageChange } from './language.js';

type SliderAction = keyof ReturnType<SliderViewOptions['actions']>;

/** How long a strip's scroll rests before its slide counts as in view: a swipe's glide ends first, as in the read view. */
const SETTLE_MS = 120;

/**
 * An image slider (a carousel) in the editor, its slides in the strip they
 * always had, and on touch a bar under it: ‹ and › to the slide before and
 * after, the count between them ("2 / 5"), and for the slide in view "Thêm
 * ảnh" (a picture after it), "Đổi ảnh" (another picture in its place, for a
 * picture), "Xóa ảnh" (or "Xóa trang" for text), and ⋯, which opens the
 * slider's row in the dock; the two that pick a picture only where one may
 * be picked (`pictures`). CSS shows the bar on touch, in an editor that can
 * be edited now.
 *
 * A view, not schema: wrapped around editor-core's node through
 * createSchemaExtensions' `extend`, the strip drawn as its renderHTML draws
 * it. Which slide is in view is the strip's scroll, this editor's own: never
 * in the document, and never the selection, so a swipe or a ‹ moves no
 * caret and brings no keyboard. Its buttons act on the slide in view when
 * tapped, as laid out then. update() only draws the bar again; nothing here
 * dispatches but a button's click, through the root's actions.
 */
export function withSliderView(carousel: AnyExtension, options: SliderViewOptions): AnyExtension {
  return (carousel as TiptapNode).extend({
    addNodeView() {
      return ({ node, view, getPos }) => new SliderView(node, view, getPos, options);
    },
  });
}

/** The carousel's own element, as editor-core's renderHTML draws it. */
function drawStrip(node: ProseMirrorNode): { dom: HTMLElement; contentDOM: HTMLElement } {
  const spec = node.type.spec.toDOM?.(node);
  const drawn = spec ? DOMSerializer.renderSpec(document, spec) : null;
  const dom = drawn?.dom instanceof HTMLElement ? drawn.dom : document.createElement('div');

  return { dom, contentDOM: drawn?.contentDOM ?? dom };
}

class SliderView implements NodeView {
  public readonly dom: HTMLElement;
  public readonly contentDOM: HTMLElement;
  private readonly strip: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly previous: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  // The count: "2 / 5" for the eye, "Slide 2 of 5" for a screen reader.
  private readonly seen: HTMLElement;
  private readonly heard: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly add: HTMLButtonElement;
  private readonly addText: HTMLElement;
  private readonly change: HTMLButtonElement;
  private readonly remove: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly stopLanguage: () => void;
  // The slide in view, as last counted.
  private current = 0;
  private settling: ReturnType<typeof setTimeout> | undefined;
  private recounting = 0;

  public constructor(
    private node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    private readonly options: SliderViewOptions,
  ) {
    const strip = drawStrip(node);
    this.strip = strip.dom;
    this.contentDOM = strip.contentDOM;

    this.previous = islandButton('zre-slider__step', () => this.step(-1), icon('chevron_left'));
    this.next = islandButton('zre-slider__step', () => this.step(1), icon('chevron_right'));
    const count = document.createElement('p');
    count.className = 'zre-slider__count';
    count.setAttribute('aria-live', 'polite');
    this.seen = document.createElement('span');
    this.seen.setAttribute('aria-hidden', 'true');
    this.heard = document.createElement('span');
    this.heard.className = 'zre-visually-hidden';
    count.append(this.seen, this.heard);
    this.nav = document.createElement('div');
    this.nav.className = 'zre-slider__nav';
    this.nav.append(this.previous, count, this.next);

    this.addText = document.createElement('span');
    this.add = islandButton('zre-slider__action', () => this.act('addPicture'), icon('add'), this.addText);
    this.change = islandButton('zre-slider__action', () => this.act('changePicture'));
    this.remove = islandButton('zre-slider__action', () => this.act('deleteSlide'));
    this.more = islandButton('zre-slider__more', () => this.act('options'), icon('more_horiz'));
    this.actions = document.createElement('div');
    this.actions.className = 'zre-slider__actions';
    this.actions.append(this.add, this.change, this.remove, this.more);

    // An island in the editable text, its events and changes its own.
    this.bar = document.createElement('div');
    this.bar.className = 'zre-slider__bar';
    this.bar.setAttribute('contenteditable', 'false');
    this.bar.append(this.nav, this.actions);

    this.dom = document.createElement('div');
    this.dom.className = 'zre-slider';
    this.dom.append(this.strip, this.bar);
    this.contentDOM.addEventListener('scroll', this.onScroll, { passive: true });
    this.stopLanguage = onLanguageChange(view, () => this.draw());
    this.draw();
  }

  /**
   * The bar for the slider and the slide in view: the count, the ends (a
   * button there says it does nothing, aria-disabled, so focus stays on
   * it), the slide's own actions, all in the editor's language. Nothing to
   * step through with one slide; no actions where the slides may not change.
   */
  private draw(): void {
    const words = this.options.words();
    const total = this.node.childCount;
    const index = Math.max(0, Math.min(this.current, total - 1));
    this.current = index;
    setHidden(this.nav, total < 2);
    setText(this.seen, `${index + 1} / ${total}`);
    setText(this.heard, fill(words.count, { current: index + 1, total }));
    setAttr(this.previous, 'aria-label', words.previous);
    setAttr(this.previous, 'aria-disabled', String(index === 0));
    setAttr(this.next, 'aria-label', words.next);
    setAttr(this.next, 'aria-disabled', String(index >= total - 1));

    const picture = this.node.maybeChild(index)?.type.name === 'image';
    const pictures = this.options.pictures();
    setHidden(this.actions, !this.options.offer());
    setHidden(this.add, !pictures);
    setAttr(this.add, 'aria-label', words.addPicture);
    setText(this.addText, words.addPictureShort);
    setHidden(this.change, !picture || !pictures);
    setText(this.change, words.changePicture);
    setText(this.remove, picture ? words.deletePicture : words.deleteSlide);
    setAttr(this.more, 'aria-label', words.options);
  }

  /** Where a slide starts once snapped: the strip's own start, inside its scroll padding. */
  private snapStart(): number {
    const box = this.contentDOM.getBoundingClientRect();
    const padding = parseFloat(getComputedStyle(this.contentDOM).scrollPaddingLeft) || 0;

    return box.left + this.contentDOM.clientLeft + padding;
  }

  /** The slide in view, as laid out now: the one whose start is nearest where a slide snaps. */
  private inView(): number {
    const start = this.snapStart();
    let found = 0;
    let nearest = Infinity;
    Array.from(this.contentDOM.children).forEach((slide, index) => {
      const distance = Math.abs(slide.getBoundingClientRect().left - start);
      if (distance < nearest) {
        found = index;
        nearest = distance;
      }
    });

    return Math.max(0, Math.min(found, this.node.childCount - 1));
  }

  private show(index: number): void {
    if (index !== this.current) {
      this.current = index;
      this.draw();
    }
  }

  /** ‹ and ›: the strip to the slide before or after the one in view, gliding unless the reader asks for less motion. */
  private step(direction: -1 | 1): void {
    const index = this.inView() + direction;
    const slide = this.contentDOM.children[index];
    if (index < 0 || index >= this.node.childCount || !slide) {
      return;
    }
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const left = this.contentDOM.scrollLeft + slide.getBoundingClientRect().left - this.snapStart();
    this.contentDOM.scrollTo({ left, behavior: still ? 'auto' : 'smooth' });
    this.show(index);
  }

  /**
   * A button's action on the slide in view, as laid out at the tap; nothing
   * once the slider is gone, nor a picture to pick where none may be.
   */
  private act(action: SliderAction): void {
    const pos = this.getPos();
    const picks = action === 'addPicture' || action === 'changePicture';
    if (pos === undefined || !this.view.editable || !this.options.offer() || (picks && !this.options.pictures())) {
      return;
    }
    const index = this.inView();
    this.show(index);
    this.options.actions()[action](pos, index);
  }

  /** A swipe's glide over: its slide is the one in view. */
  private readonly onScroll = (): void => {
    clearTimeout(this.settling);
    this.settling = setTimeout(() => this.show(this.inView()), SETTLE_MS);
  };

  public update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    const before = this.node;
    this.node = node;
    if (node.attrs !== before.attrs) {
      // Its shape: the attributes renderHTML gives it now.
      const drawn = drawStrip(node).dom;
      Array.from(this.strip.attributes).forEach(({ name }) => {
        if (!drawn.hasAttribute(name)) {
          this.strip.removeAttribute(name);
        }
      });
      Array.from(drawn.attributes).forEach(({ name, value }) => setAttr(this.strip, name, value));
    }
    this.draw();
    if (node.childCount !== before.childCount) {
      // A slide added or taken before the one in view moves another under
      // the strip's scroll: counted again once the slides are drawn.
      cancelAnimationFrame(this.recounting);
      this.recounting = requestAnimationFrame(() => this.show(this.inView()));
    }

    return true;
  }

  /** The bar's events are its own: no selection, no drag. A swipe of the strip is the strip's. */
  public stopEvent(event: Event): boolean {
    return event.target instanceof Node && this.bar.contains(event.target);
  }

  /** The bar is this view's own, and so are its elements' attributes: ProseMirror reads only the slides. */
  public ignoreMutation(mutation: ViewMutationRecord): boolean {
    return (
      this.bar.contains(mutation.target) ||
      (mutation.type === 'attributes' && (mutation.target === this.dom || mutation.target === this.strip))
    );
  }

  public destroy(): void {
    clearTimeout(this.settling);
    cancelAnimationFrame(this.recounting);
    this.contentDOM.removeEventListener('scroll', this.onScroll);
    this.stopLanguage();
  }
}
