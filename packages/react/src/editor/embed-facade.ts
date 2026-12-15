import { embedFrame, mediaAlign, safeHref } from '@codertapsu/editor-core';
import type { AnyExtension, Node as TiptapNode } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView, NodeView } from '@tiptap/pm/view';

import { buildEmbedPlayer } from '@codertapsu/editor-render';

import { icon } from './islands.js';
import { onLanguageChange } from './language.js';

/** The play button's name for a provider ("Play YouTube"), in the editor's language. */
export type EmbedPlayLabel = (provider: string) => string;

/**
 * An embed in the editor as a card first: the provider's name and the link,
 * with a play button. Its player (buildEmbedPlayer) is built only when that
 * is pressed, on a phone or with a mouse alike, so no third-party frame
 * loads before someone asks for it; a press elsewhere on the card selects
 * the embed. An embed with no player (a provider outside the allowlist, a
 * bad id) shows its link only. Aligned (schema 2), the card sits where its
 * line puts it.
 *
 * A view, not schema: wrapped around editor-core's embed node through
 * createSchemaExtensions' `extend`. The play button's name is read as the
 * card is drawn, and again on a language change.
 */
export function withEmbedFacade(embed: AnyExtension, label: EmbedPlayLabel): AnyExtension {
  return (embed as TiptapNode).extend({
    addNodeView() {
      return ({ node, view }) => new EmbedFacade(node, view, label);
    },
  });
}

class EmbedFacade implements NodeView {
  public readonly dom: HTMLElement;
  private readonly stopLanguage: () => void;

  public constructor(
    private node: ProseMirrorNode,
    view: EditorView,
    private readonly label: EmbedPlayLabel,
  ) {
    this.dom = document.createElement('div');
    this.dom.className = 'zre-embed';
    this.dom.contentEditable = 'false';
    this.place();
    this.render();
    this.stopLanguage = onLanguageChange(view, this.nameButton);
  }

  /** Where the card sits (schema 2): at the start by default. */
  private place(): void {
    const align = mediaAlign(this.node.attrs['align']);
    this.dom.classList.toggle('zre-embed--center', align === 'center');
    this.dom.classList.toggle('zre-embed--right', align === 'right');
  }

  /**
   * The card, or a playing player: the same node either way. Its play
   * button plays it; a press anywhere else on the card selects the embed
   * (ProseMirror's own click, SelectMediaOnTap's tap), for its row.
   */
  private render(): void {
    const { provider, providerId, url } = this.node.attrs;
    const frame = embedFrame(provider, providerId);
    const href = safeHref(url);
    const card = document.createElement('div');
    card.className = 'zre-embed__card';

    const glyph = icon(frame ? 'play_circle' : 'link', 'zre-embed__icon');
    const name = document.createElement('span');
    name.className = 'zre-embed__name';
    name.textContent = frame?.title ?? '';
    const link = document.createElement('span');
    link.className = 'zre-embed__link';
    link.textContent = href ?? '';

    if (frame) {
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'zre-embed__play';
      play.append(glyph);
      play.addEventListener('click', (event) => {
        // Handled: not a tap to select the embed (SelectMediaOnTap skips it).
        event.preventDefault();
        this.play();
      });
      card.append(play, name, link);
    } else {
      card.append(glyph, name, link);
    }
    this.dom.replaceChildren(card);
    this.nameButton();
  }

  /** The play button's name ("Play YouTube"), in the editor's language; a playing player has none to name. */
  private readonly nameButton = (): void => {
    const play = this.dom.querySelector('.zre-embed__play');
    const frame = embedFrame(this.node.attrs['provider'], this.node.attrs['providerId']);
    if (play && frame) {
      play.setAttribute('aria-label', this.label(frame.title));
    }
  };

  /** The player, in the card's place; focus moves to it rather than dropping to the page with the card. */
  private play(): void {
    const { provider, providerId, width, height } = this.node.attrs;
    const player = buildEmbedPlayer(document, provider, providerId, { width, height });
    if (player) {
      this.dom.replaceChildren(player);
      player.querySelector('iframe')?.focus();
    }
  }

  /** The play button and the player handle their own events; ProseMirror stays out of them. */
  public stopEvent(event: Event): boolean {
    return event.target instanceof Element && Boolean(event.target.closest('.zre-embed__play, iframe'));
  }

  /** Swapping the card for the player is this view's own business. */
  public ignoreMutation(): boolean {
    return true;
  }

  public update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    const changed = ['provider', 'providerId', 'url'].some((key) => node.attrs[key] !== this.node.attrs[key]);
    this.node = node;
    this.place();
    if (changed) {
      this.render();
    }

    return true;
  }

  public destroy(): void {
    this.stopLanguage();
  }
}
