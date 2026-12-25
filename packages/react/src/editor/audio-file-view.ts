import { safeMediaSrc } from '@codertapsu/editor-core';
import { isAudioFile, keepPlace, type PlaceStorage } from '@codertapsu/editor-render';
import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import { DOMSerializer, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView, NodeView } from '@tiptap/pm/view';

import { islandButton, setText } from './islands.js';
import { onLanguageChange } from './language.js';
import type { SpeechToText } from './speech-runs.js';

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
 *
 * Under the player, where the host turns speech into text and the editor
 * takes edits (SpeechToText), a button that does; while it works, a line
 * says so, and the button cancels it. The line pushes the button on, so that
 * the second press of a double one meets no Cancel. Tab reaches the button
 * from the player, as no row of the dock has it.
 */
class AudioFileView implements NodeView {
  public readonly dom = document.createElement('div');
  private readonly player = document.createElement('audio');
  private readonly text = document.createElement('div');
  // There from the first, empty: a screen reader hears what changes in it.
  private readonly status = document.createElement('span');
  private readonly button = islandButton('zre-audio__button', () => this.press());
  private readonly stops: (() => void)[];
  private card: HTMLElement | null = null;

  public constructor(
    private node: ProseMirrorNode,
    view: EditorView,
    storage: PlaceStorage | null | undefined,
    private readonly speech: SpeechToText | undefined,
  ) {
    this.dom.className = 'zre-audio';
    this.dom.contentEditable = 'false';
    this.player.controls = true;
    this.player.preload = 'none';
    this.text.className = 'zre-audio__text';
    this.status.setAttribute('role', 'status');
    this.button.tabIndex = 0;
    this.text.append(this.status, this.button);
    this.stops = [
      ...(storage ? [keepPlace(this.player, storage)] : []),
      ...(speech
        ? [
            speech.offered.subscribe(this.renderText),
            speech.runs.subscribe(this.renderText),
            onLanguageChange(view, this.renderText),
          ]
        : []),
    ];
    this.render();
  }

  /** The button's line: gone where there is nothing to press. */
  private readonly renderText = (): void => {
    const src = addressOf(this.node);
    const run = src === null ? undefined : this.speech?.runs.get().get(src);
    const words = this.speech?.words();
    this.text.hidden = !run && (src === null || !this.speech?.offered.get());
    setText(this.status, (run && words?.working) ?? '');
    setText(this.button, (run ? words?.cancel : words?.offer) ?? '');
  };

  private readonly press = (): void => {
    const src = addressOf(this.node);
    const run = src === null ? undefined : this.speech?.runs.get().get(src);
    if (run) {
      run.cancel();
    } else if (src !== null) {
      const { duration } = this.player;
      this.speech?.press(src, Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null);
    }
  };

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
      this.dom.append(card, this.player, ...(this.speech ? [this.text] : []));
    }
    this.card = card;
    this.renderText();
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
    return event.target === this.player || this.text.contains(event.target as Node | null);
  }

  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    this.stops.forEach((stop) => stop());
    this.player.pause();
  }
}

/**
 * editor-core's file node, a sound file drawn with a player (AudioFileView).
 * Any other file is drawn by the node itself. A view, not schema: what is
 * stored is the same. `storage` keeps where each was stopped; `speech` turns
 * one into text.
 */
export function withAudioPlayer(
  file: AnyExtension,
  storage?: PlaceStorage | null,
  speech?: SpeechToText,
): AnyExtension {
  return (file as TiptapNode).extend({
    addNodeView() {
      // None for a file that does not play: ProseMirror then draws the node as its schema says.
      return ({ node, view }) => (plays(node) ? new AudioFileView(node, view, storage, speech) : null) as NodeView;
    },
  });
}
