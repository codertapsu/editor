import { isReferenceKind } from '@codertapsu/editor-core';
import type { ReferencePicture } from '@codertapsu/editor-render';
import { loadable, nearScreen, notLoaded, pictureGone, roomOf } from '@codertapsu/editor-render/reference-pictures';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';

import { afterComposition } from './after-composition.js';
import { NO_ROOM } from './card-room.js';
import { type ChipPicture, storedChip } from './chip-view.js';
import { redraw } from './redraw.js';
import { knownReference } from './reference-states.js';

/**
 * How long a chip has to stand alone on its line before its picture comes, in
 * milliseconds: one just put in may be the first word of a sentence.
 */
export const ALONE_FOR = 800;

interface ChipPicturesOptions {
  editor: Editor;
  /** The host's provider for a kind, as for the chips themselves (ChipViewOptions). */
  provider: (kind: ReferenceKind) => ReferenceProvider | undefined;
  /** When the document changed last, as Date.now tells it: the chips in it by then may be as new. */
  changedAt: number;
  /** Has every chip asked again for what is not known of its target, or no longer sure. */
  ask: () => void;
}

/** What draws the pictures of one editor's chips (chipPictures). */
export interface ChipPictures {
  /** The room for each picture on its line, and for its chip what makes it (ChipPicture). */
  over: (doc: ProseMirrorNode) => DecorationSet;
  /** The document changed, or what is known of its chips: once for all that comes together. */
  changed: () => void;
  destroy: () => void;
}

/** A line with a chip alone on it, from the start of the top-level block it is in or is. */
interface Line {
  offset: number;
  size: number;
  /** Where the chip is on it. */
  at: number;
  chip: ProseMirrorNode;
  align: unknown;
}

/** What is drawn over a document, and its name: another where anything of it differs. */
interface Drawn {
  doc: ProseMirrorNode;
  set: DecorationSet;
  name: string;
}

/**
 * Since when each chip has been seen alone, by its node, which stays the same
 * through changes beside it. Kept apart from any one ChipPictures: an editor's
 * plugins may be built anew, and what was drawn stays drawn.
 */
const since = new WeakMap<ProseMirrorNode, number>();

// By block: most of a document is the same after a change, and is read once.
const read = new WeakMap<ProseMirrorNode, readonly Line[]>();

/** The chip a paragraph holds and nothing else, blanks aside. */
function chipAlone(paragraph: ProseMirrorNode): { chip: ProseMirrorNode; at: number } | null {
  let alone: { chip: ProseMirrorNode; at: number } | null = null;
  let others = false;
  paragraph.forEach((child, at) => {
    if (child.type.name === 'mention' && !alone) {
      alone = { chip: child, at: at + 1 };
    } else {
      others ||= !child.isText || child.text?.trim() !== '';
    }
  });

  return others ? null : alone;
}

function linesIn(block: ProseMirrorNode): readonly Line[] {
  const known = read.get(block);
  if (known) {
    return known;
  }
  const lines: Line[] = [];
  const visit = (node: ProseMirrorNode, offset: number): void => {
    if (node.type.name === 'paragraph') {
      const alone = chipAlone(node);
      if (alone) {
        lines.push({ ...alone, offset, size: node.nodeSize, align: node.attrs['textAlign'] });
      }
    } else if (!node.isTextblock && !NO_ROOM.has(node.type.name)) {
      node.forEach((child, at) => visit(child, offset + 1 + at));
    }
  };
  visit(block, 0);
  read.set(block, lines);

  return lines;
}

/**
 * A picture for its chip to hold, loaded as the writer comes near it. No
 * `<img>`: a phone's keyboard counts one as a letter of the text, and what it
 * composes further on would go to the wrong place as the picture comes or
 * goes. An empty element is nothing to it.
 */
function pictureElement({ src }: ReferencePicture, gone: () => void): HTMLElement {
  const element = document.createElement('span');
  nearScreen([element], () => {
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
      element.style.backgroundImage = `url("${src.replace(/["\\\n]/g, encodeURIComponent)}")`;
    };
    image.onerror = () => {
      notLoaded(src);
      gone();
    };
    image.src = src;
  });

  return element;
}

/**
 * The pictures of what an editor's chips point at (ReferenceState.picture),
 * each under its chip while that stands alone on its line: with a word beside
 * it, in a list or in a table, a chip is only its name.
 *
 * The line stays a line. Its room for the picture is drawn after its text by
 * the stylesheet, from attributes on it, and the picture is in the chip, an
 * island in the text, over that room: a caret beside the chip, a word a phone's
 * keyboard composes there, and Backspace find what they find beside any chip,
 * and a press on the picture is one on the chip. As a word comes to stand
 * beside the chip the attributes alone go: the chip keeps its picture, unseen,
 * and nothing in the text is another. Nothing is stored.
 */
export function chipPictures({ editor, provider, changedAt, ask }: ChipPicturesOptions): ChipPictures {
  const { view } = editor;
  /** What makes each picture, by its chip's target and its address: the same one while nothing changed, so that the chip keeps it. */
  const makers = new Map<string, ChipPicture['zreChipPicture']>();
  let drawn: Drawn | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting: (() => void) | null = null;
  let looking = false;
  let gone = false;

  const each = (doc: ProseMirrorNode, tell: (line: Line, pos: number) => void): void =>
    doc.forEach((block, pos) => linesIn(block).forEach((line) => tell(line, pos)));

  const makerOf = (from: ReferenceProvider, kind: ReferenceKind, id: string, picture: ReferencePicture) => {
    const name = `${kind}:${id}:${picture.src}`;
    const known = makers.get(name);
    if (known) {
      return known;
    }
    const make = (): HTMLElement =>
      pictureElement(picture, () => {
        // Another try is another picture.
        makers.delete(name);
        if (!gone) {
          pictureGone(from, kind, id);
          ask();
          changed();
        }
      });
    makers.set(name, make);

    return make;
  };

  const build = (doc: ProseMirrorNode): Drawn => {
    const decorations: Decoration[] = [];
    const names: string[] = [];
    const now = Date.now();
    let next = Infinity;
    each(doc, ({ chip, offset, size, at, align }, pos) => {
      const { kind, id } = storedChip(chip.attrs);
      const from = isReferenceKind(kind) ? provider(kind) : undefined;
      const picture = from && isReferenceKind(kind) ? loadable(knownReference(from, kind, id)?.picture) : null;
      if (!since.has(chip)) {
        since.set(chip, now);
      }
      if (!from || !isReferenceKind(kind) || !picture) {
        return;
      }
      const wait = (since.get(chip) ?? now) + ALONE_FOR - now;
      if (wait > 0) {
        next = Math.min(next, wait);

        return;
      }
      const start = pos + offset;
      names.push(`${start}:${picture.src}`);
      const spec: ChipPicture = { zreChipPicture: makerOf(from, kind, id, picture) };
      decorations.push(
        Decoration.node(start, start + size, {
          class: ['zre-picture-line', (align === 'center' || align === 'right') && `zre-picture-line--${align}`]
            .filter(Boolean)
            .join(' '),
          style: Object.entries(roomOf(picture))
            .map(([name, value]) => `${name}: ${value}`)
            .join('; '),
        }),
        Decoration.node(start + at, start + at + chip.nodeSize, {}, spec),
      );
    });
    clearTimeout(timer);
    timer = next < Infinity ? setTimeout(look, next) : undefined;

    return { doc, set: DecorationSet.create(doc, decorations), name: names.join('\n') };
  };
  const over = (doc: ProseMirrorNode): DecorationSet => {
    if (drawn?.doc !== doc) {
      drawn = build(doc);
    }

    return drawn.set;
  };
  /** Draws what differs: the same state again, for the view to read the decorations anew. Not in the middle of a word. */
  const look = (): void => {
    if (gone || view.isDestroyed) {
      return;
    }
    if (view.composing) {
      stopWaiting ??= afterComposition(editor, () => {
        stopWaiting = null;
        look();
      });

      return;
    }
    const now = build(view.state.doc);
    if (drawn?.doc !== now.doc || drawn.name !== now.name) {
      drawn = now;
      redraw(view);
    }
  };
  const changed = (): void => {
    if (!looking) {
      looking = true;
      queueMicrotask(() => {
        looking = false;
        look();
      });
    }
  };
  if (Date.now() - changedAt >= ALONE_FOR) {
    each(view.state.doc, ({ chip }) => since.set(chip, since.get(chip) ?? -Infinity));
  }
  changed();

  return {
    over,
    changed,
    destroy: () => {
      gone = true;
      clearTimeout(timer);
      stopWaiting?.();
    },
  };
}
