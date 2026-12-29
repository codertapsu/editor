import type { ReferencePicture } from './models/reference-picture.model.js';
import { notLoaded, roomOf } from './reference-pictures.js';

/** The kind and the id render-rich-content writes on a chip as classes, the one thing a sanitizer keeps that can hold them. */
const KIND = /(?:^|\s)zdoc-mention--(\w+)/;
const ID = /(?:^|\s)zdoc-ref-(\S+)/;

/** What a chip of a read view points at, as its classes say it; null where they do not. */
export function targetOf(chip: HTMLElement): { kind: string; id: string } | null {
  const kind = KIND.exec(chip.className)?.[1];
  const written = ID.exec(chip.className)?.[1];
  try {
    return kind && written ? { kind, id: decodeURIComponent(written) } : null;
  } catch {
    return null;
  }
}

/**
 * The line of a read view a chip stands alone on, blanks aside, where there
 * is room under it: a paragraph, in no list, which stays one, and in no table,
 * which keeps its shape. As a link that becomes a card (linkAlone).
 */
export function lineOf(chip: HTMLElement, root: HTMLElement): HTMLElement | null {
  const line = chip.closest('p');
  // The page may show the whole of `root` in a list of its own.
  const shut = line?.parentElement?.closest('li, td, th');
  if (!line || !root.contains(line) || (shut && root.contains(shut) && shut !== root)) {
    return null;
  }

  return line.querySelectorAll('.zdoc-mention, br, img').length === 1 &&
    line.textContent?.trim() === chip.textContent?.trim()
    ? line
    : null;
}

/** A picture for its chip to hold: loaded as the reader comes near it, and said by the chip's own name. */
function pictureElement({ src, width, height }: ReferencePicture, gone: () => void): HTMLImageElement {
  const image = document.createElement('img');
  image.className = 'zdoc-mention__picture';
  image.alt = '';
  image.width = width;
  image.height = height;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.referrerPolicy = 'no-referrer';
  // A press on it is one on its chip.
  image.draggable = false;
  image.addEventListener(
    'error',
    () => {
      notLoaded(src);
      gone();
    },
    { once: true },
  );
  image.src = src;

  return image;
}

/**
 * Puts `picture` under a chip, in place of the one there, or takes that away:
 * its room on the line, and the picture in the chip, whose link it is then.
 */
export function setPicture(
  chip: HTMLElement,
  line: HTMLElement,
  picture: ReferencePicture | null,
  gone: () => void,
): void {
  chip.querySelector(':scope > .zdoc-mention__picture')?.remove();
  line.classList.toggle('zdoc-picture-line', picture !== null);
  for (const [name, value] of Object.entries(roomOf(picture ?? { src: '', width: 1, height: 1 }))) {
    if (picture) {
      line.style.setProperty(name, value);
    } else {
      line.style.removeProperty(name);
    }
  }
  if (!picture) {
    // As the markup had it: neither attribute left there empty.
    ['class', 'style'].filter((name) => line.getAttribute(name) === '').forEach((name) => line.removeAttribute(name));

    return;
  }
  chip.append(pictureElement(picture, gone));
}
