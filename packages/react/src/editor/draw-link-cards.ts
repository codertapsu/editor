import type { LinkPreviews } from '@codertapsu/editor-render';
import { awaitPreview, knownPreview, linkAlone, mayPreview, siteOnCard } from '@codertapsu/editor-render/link-previews';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

import type { LinkCardDrawer } from './link-cards.js';

/** How long after the last change a new address is asked about: one being written is many on the way. */
export const ASK_AFTER = 800;

/** Where a list of addresses stays one, and a table keeps its shape: no card in there, as in the read view. */
const NO_ROOM: ReadonlySet<string> = new Set(['listItem', 'taskItem', 'tableCell', 'tableHeader']);

/** A card's picture, in pixels, inside its border: .zre-link-card in editor.scss, with words about the page and without. */
const PICTURE = { width: 88, height: 96, short: 60 };

/** How a picture fills its part of a card, whatever its own shape: cut on both sides, or above and below. */
function fitOf({ naturalWidth, naturalHeight }: HTMLImageElement, height: number): string {
  const width = (naturalWidth / (naturalHeight || 1)) * height;

  return width > PICTURE.width
    ? `right ${Math.round((PICTURE.width - width) / 2)}px center / auto 100%`
    : `right center / ${PICTURE.width}px auto`;
}

/** How many characters the line with the host takes at most: a longer name of the site's is cut, the host never. */
const SITE_MOST = 48;
const shortened = (name: string, most: number): string =>
  name.length > Math.max(8, most) ? `${name.slice(0, Math.max(8, most) - 1).trimEnd()}…` : name;

/** A line that may be a card, from the start of the top-level block it is in or is. */
interface Spot {
  offset: number;
  size: number;
  href: string;
}

// By block: most of a document is the same after a change, and is read once.
const read = new WeakMap<ProseMirrorNode, readonly Spot[]>();

function spotsIn(block: ProseMirrorNode): readonly Spot[] {
  const known = read.get(block);
  if (known) {
    return known;
  }
  const spots: Spot[] = [];
  const visit = (node: ProseMirrorNode, offset: number): void => {
    if (node.type.name === 'paragraph') {
      const href = node.children.every((child) => child.isText)
        ? linkAlone(
            node.children.map(({ marks, text = '' }) => ({
              text,
              href: (marks.find(({ type }) => type.name === 'link')?.attrs['href'] as string | undefined) ?? null,
            })),
          )
        : null;
      if (href && mayPreview(href)) {
        spots.push({ offset, size: node.nodeSize, href });
      }
    } else if (!node.isTextblock && !NO_ROOM.has(node.type.name)) {
      node.forEach((child, at) => visit(child, offset + 1 + at));
    }
  };
  visit(block, 0);
  read.set(block, spots);

  return spots;
}

/**
 * Draws the cards of one editor (LinkCards): on each line that is a link
 * alone, once its page has said what it is, the attributes the stylesheet
 * draws a card from (.zre-link-card). A page is asked about a moment after
 * the last change, once for everybody on the page (link-previews).
 */
export function drawLinkCards(view: EditorView, preview: LinkPreviews): LinkCardDrawer {
  // The last document drawn over, and what was drawn: read for each of the view's updates.
  let drawn: { doc: ProseMirrorNode; cards: DecorationSet } | null = null;
  const waits = new Map<string, () => void>();
  // By address, each picture that has loaded; null while it loads, and for one that never does.
  const pictures = new Map<string, HTMLImageElement | null>();
  let gone = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** The picture at an address once it is there: a card is drawn without it until then, and without one that fails. */
  const loaded = (source: string): HTMLImageElement | null => {
    const known = pictures.get(source);
    if (known === undefined) {
      pictures.set(source, null);
      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      image.onload = () => {
        pictures.set(source, image);
        draw();
      };
      image.src = source;
    }

    return known ?? null;
  };

  const cardOver = (pos: number, { size, href }: Spot): Decoration | null => {
    const page = knownPreview(preview, href);
    if (!page) {
      return null;
    }
    const { host, name } = siteOnCard(href, page.siteName);
    const about = [name ? `${host} · ${shortened(name, SITE_MOST - host.length)}` : host, page.description]
      .filter(Boolean)
      .join('\n');
    const picture = page.picture ? loaded(page.picture) : null;

    return Decoration.node(pos, pos + size, {
      class: ['zre-link-card', !page.description && 'zre-link-card--short', picture && 'zre-link-card--picture']
        .filter(Boolean)
        .join(' '),
      'data-card-title': page.title,
      'data-card-about': about,
      ...(picture && {
        style: [
          `--zre-card-picture: url("${picture.src.replace(/["\\\n]/g, encodeURIComponent)}")`,
          `--zre-card-fit: ${fitOf(picture, page.description ? PICTURE.height : PICTURE.short)}`,
        ].join('; '),
      }),
    });
  };
  const over = (doc: ProseMirrorNode): DecorationSet => {
    if (drawn?.doc !== doc) {
      const cards: Decoration[] = [];
      doc.forEach((block, pos) => {
        for (const spot of spotsIn(block)) {
          const card = cardOver(pos + spot.offset, spot);
          if (card) {
            cards.push(card);
          }
        }
      });
      drawn = { doc, cards: cards.length > 0 ? DecorationSet.create(doc, cards) : DecorationSet.empty };
    }

    return drawn.cards;
  };
  /** An answer came: the same state again, for the view to read the cards anew. Not in the middle of a word. */
  const draw = (): void => {
    if (gone || view.isDestroyed) {
      return;
    }
    drawn = null;
    if (!view.composing) {
      view.updateState(view.state);
    }
  };
  const ask = (): void => {
    timer = undefined;
    const wanted = new Set<string>();
    view.state.doc.forEach((block) => spotsIn(block).forEach(({ href }) => wanted.add(href)));
    waits.forEach((stop, href) => {
      if (!wanted.has(href)) {
        stop();
        waits.delete(href);
      }
    });
    for (const href of wanted) {
      if (!waits.has(href) && knownPreview(preview, href) === undefined) {
        let answered = false;
        const stop = awaitPreview(preview, href, (page) => {
          answered = true;
          waits.delete(href);
          if (page) {
            draw();
          }
        });
        if (!answered) {
          waits.set(href, stop);
        }
      }
    }
  };
  const changed = (): void => {
    clearTimeout(timer);
    timer = setTimeout(ask, ASK_AFTER);
  };
  // What another editor or a read view on the page was told already shows at once.
  queueMicrotask(draw);
  ask();

  return {
    over,
    changed,
    destroy: () => {
      gone = true;
      clearTimeout(timer);
      waits.forEach((stop) => stop());
      waits.clear();
    },
  };
}
