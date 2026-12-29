import type { ReferenceKind } from '@codertapsu/editor-core';

import type { ReferencePicture } from './models/reference-picture.model.js';
import type { ReferenceStates } from './models/reference-states.model.js';
import { answeredAt, doubtReference } from './reference-states.js';

export { nearScreen } from './near-screen.js';

/**
 * The pictures of what chips point at (ReferencePicture), for the editors and
 * the read views of a page alike: a chip alone on its line has one under it.
 */

/** How long after a picture did not load its address is tried again, in milliseconds. */
export const RETRY_AFTER = 60_000;
/** An answer this young is not doubted: asked for again, it would say the same. */
const JUST_SAID = 2_000;

/** Each address that did not load, and when: for the whole page. */
const failed = new Map<string, number>();

/** `picture`, unless there is none, or it did not load a moment ago. */
export function loadable(picture: ReferencePicture | null | undefined): ReferencePicture | null {
  const at = picture ? (failed.get(picture.src) ?? -Infinity) : -Infinity;

  return picture && Math.abs(Date.now() - at) >= RETRY_AFTER ? picture : null;
}

/** An address did not load: loadable knows it from then on. */
export function notLoaded(src: string): void {
  failed.set(src, Date.now());
}

/** What the stylesheets keep a picture's room by, on its line (_blocks.scss's chip-picture): its width, and its shape. */
export const roomOf = ({ width, height }: ReferencePicture): Readonly<Record<string, string>> => ({
  '--zdoc-picture-width': `${width}px`,
  '--zdoc-picture-ratio': `${width / height}`,
});

/**
 * A target's picture did not load: it may have another since `provider` said
 * so, and is asked about again at its chip's next need. Not where that was
 * said just now.
 */
export function pictureGone(provider: ReferenceStates, kind: ReferenceKind, id: string): void {
  if (Date.now() - answeredAt(provider, kind, id) > JUST_SAID) {
    doubtReference(provider, kind, id);
  }
}
