import { isReferenceKind, type ReferenceKind } from '@codertapsu/editor-core';

import { lineOf, setPicture, targetOf } from './chip-line.js';
import type { PrintOptions } from './models/print-options.model.js';
import type { ReferencePicture } from './models/reference-picture.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';
import { loadable } from './reference-pictures.js';
import { awaitReference, freshReference, knownReference } from './reference-states.js';
import { renderRichContent } from './render-rich-content.js';

export type { PrintOptions } from './models/print-options.model.js';

/** How long it waits for the pictures: one not in by then is printed as the space it takes. */
const PICTURES_MS = 10_000;

/** Puts the page back as it was before the last document was printed. */
let putBack: () => void = () => undefined;

/** The picture `provider` says a target has, asked for where that was not said a moment ago. */
const pictureOf = (provider: ReferenceStates, kind: ReferenceKind, id: string): Promise<ReferencePicture | null> =>
  new Promise((resolve) => {
    const tell = () => resolve(loadable(knownReference(provider, kind, id)?.picture));
    awaitReference(provider, kind, id, tell);
    if (typeof provider.resolve !== 'function' || freshReference(provider, kind, id) !== undefined) {
      tell();
    }
  });

/** Puts the pictures of what the chips in `view` point at under those that stand alone on their line. */
async function chipPictures(view: HTMLElement, references: PrintOptions['references'] = {}): Promise<void> {
  await Promise.all(
    Array.from(view.querySelectorAll<HTMLElement>('.zdoc-mention'), async (chip) => {
      const target = targetOf(chip);
      const provider = target && isReferenceKind(target.kind) ? references[target.kind] : undefined;
      const line = provider && lineOf(chip, view);
      const picture = line && (await pictureOf(provider, target?.kind as ReferenceKind, target?.id ?? ''));
      if (line && picture) {
        setPicture(chip, line, picture, () => setPicture(chip, line, null, () => undefined));
      }
    }),
  );
}

/** Once every picture in `view` is in or has failed. */
async function picturesIn(view: HTMLElement): Promise<void> {
  const pictures = Array.from(view.querySelectorAll('img'));
  // Nobody scrolls to them.
  pictures.forEach((picture) => (picture.loading = 'eager'));
  await Promise.all(
    pictures
      .filter((picture) => !picture.complete)
      .map(
        (picture) =>
          new Promise((resolve) => {
            picture.addEventListener('load', resolve, { once: true });
            picture.addEventListener('error', resolve, { once: true });
          }),
      ),
  );
}

/** Once `done`, or `ms` have passed. */
async function within(ms: number, done: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    done,
    new Promise((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * Prints a stored document by itself, or saves it as a PDF, which a browser
 * offers among its printers: the read view as it is on paper (content.css),
 * under the document's name, with nothing of the page around it. Folded
 * sections print open, and it waits for the pictures, ten seconds at most,
 * those of what chips point at too, where the page lends what knows them.
 *
 * The page needs the read view's styles. What is printed is put on `<body>`,
 * never seen on the screen, and is taken out at the person's next press, not
 * as the browser says it is done: a phone says so as its preview opens,
 * which goes on reading the page. A document asked for while another one
 * still waits for its pictures is printed in its place.
 *
 * Rejects where the page has no `window.print`. The web view of a messenger
 * may have one that does nothing: only the host knows.
 */
export async function printRichContent(
  value: unknown,
  { title, texts, viewClass = 'zdoc-view', references }: PrintOptions = {},
): Promise<void> {
  if (typeof window.print !== 'function') {
    throw new Error('This page cannot print');
  }
  putBack();

  const view = document.createElement('article');
  view.className = 'zdoc-print';
  // Not on the screen, nor for a screen reader, whatever the page's styles: only the print styles show it. Not by its
  // `hidden`, which a page's reset may keep from ever being shown ([hidden] { display: none !important }).
  view.style.display = 'none';
  if (title) {
    const heading = document.createElement('h1');
    heading.className = 'zdoc-print__title';
    heading.textContent = title;
    view.append(heading);
  }
  const content = document.createElement('div');
  content.className = viewClass;
  content.innerHTML = renderRichContent(value, texts);
  content.querySelectorAll('details').forEach((section) => (section.open = true));
  view.append(content);
  document.body.append(view);

  const page = document.documentElement;
  const name = document.title;
  const restore = () => {
    window.removeEventListener('pointerdown', restore, true);
    window.removeEventListener('keydown', restore, true);
    page.classList.remove('zdoc-printing');
    view.remove();
    // Unless the page has taken another name since.
    if (title && document.title === title) {
      document.title = name;
    }
    if (putBack === restore) {
      putBack = () => undefined;
    }
  };
  putBack = restore;

  await within(
    PICTURES_MS,
    chipPictures(content, references).then(() => picturesIn(content)),
  );
  // Another document was asked for meanwhile.
  if (putBack !== restore) {
    return;
  }
  page.classList.add('zdoc-printing');
  if (title) {
    document.title = title;
  }
  try {
    window.print();
  } catch (error) {
    restore();
    throw error;
  }
  window.addEventListener('pointerdown', restore, true);
  window.addEventListener('keydown', restore, true);
}
