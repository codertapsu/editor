import { safeMediaSrc } from '@codertapsu/editor-core';
import { isAudioFile, keepPlace, type PlaceStorage } from '@codertapsu/editor-render';
import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import { DOMSerializer, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeView } from '@tiptap/pm/view';

/** A file's address, checked as everywhere it is drawn; null for one no page may load. */
const addressOf = (node: ProseMirrorNode): string | null => safeMediaSrc(node.attrs['src']);

/** A file's name, which its card shows and its player is named by; its address without one, as in the read view. */
const nameOf = (node: ProseMirrorNode): string =>
  typeof node.attrs['name'] === 'string' && node.attrs['name'] ? node.attrs['name'] : (addressOf(node) ?? '');

const plays = (node: ProseMirrorNode): boolean =>
  addressOf(node) !== null && isAudioFile(node.attrs['format'], nameOf(node));

/** A file's card as editor-core's renderHTML writes it, address and all. */
function cardOf(node: ProseMirrorNode): HTMLElement {
  const spec = node.type.spec.toDOM?.(node);

  return spec
    ? (DOMSerializer.renderSpec(document, spec).dom as HTMLElement)
    : Object.assign(document.createElement('span'), { textContent: nameOf(node) });
}

/**
 * A sound file in the editor, a voice note say: its card, as every file has,
 * and under it the browser's own player, as the read view draws them, which
 * loads nothing before it is played, and then goes on where it was stopped
 * (keepPlace). The player takes every press on it; the block is selected by
 * its card.
 */
class AudioFileView implements NodeView {
  public readonly dom = document.createElement('div');
  private readonly player = document.createElement('audio');
  private readonly stopPlace: () => void;
  private card: HTMLElement | null = null;

  public constructor(
    private node: ProseMirrorNode,
    storage: PlaceStorage | null | undefined,
  ) {
    this.dom.className = 'zre-audio';
    this.dom.contentEditable = 'false';
    this.player.controls = true;
    this.player.preload = 'none';
    this.stopPlace = storage ? keepPlace(this.player, storage) : () => undefined;
    this.render();
  }

  private render(): void {
    const src = addressOf(this.node) ?? '';
    // The same address again would stop it playing.
    if (this.player.getAttribute('src') !== src) {
      this.player.setAttribute('src', src);
    }
    this.player.setAttribute('aria-label', nameOf(this.node));
    // The card alone is drawn again: a player taken out and put back would stop too.
    const card = cardOf(this.node);
    if (this.card) {
      this.card.replaceWith(card);
    } else {
      this.dom.append(card, this.player);
    }
    this.card = card;
  }

  public update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type || !plays(node)) {
      return false;
    }
    if (!node.sameMarkup(this.node)) {
      this.node = node;
      this.render();
    }

    return true;
  }

  public stopEvent(event: Event): boolean {
    return event.target === this.player;
  }

  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    this.stopPlace();
    this.player.pause();
  }
}

/**
 * editor-core's file node, a sound file drawn with a player (AudioFileView).
 * Any other file is drawn by the node itself. A view, not schema: what is
 * stored is the same. `storage` keeps where each was stopped.
 */
export function withAudioPlayer(file: AnyExtension, storage?: PlaceStorage | null): AnyExtension {
  return (file as TiptapNode).extend({
    addNodeView() {
      // None for a file that does not play: ProseMirror then draws the node as its schema says.
      return ({ node }) => (plays(node) ? new AudioFileView(node, storage) : null) as NodeView;
    },
  });
}
