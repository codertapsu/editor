import type { MediaAlign } from '@codertapsu/editor-core';

import type { MediaKind } from './media-kind.model.js';
import type { MediaSize } from './media-size.model.js';

/** The selected media block, as the dock shows it. Plain values only: compared on every transaction. */
export interface MediaState {
  kind: MediaKind;
  /** Its address, if it is one the app may open (safeMediaSrc). */
  src: string | null;
  /** A picture's alt text. */
  alt: string | null;
  /** A file's name. */
  name: string | null;
  size: MediaSize;
  /** A slide of a carousel: it fills the carousel's shape, so it has no size or place of its own. */
  inCarousel: boolean;
  /** Where a picture or a video sits (schema 2): null at the start, the default. */
  align: MediaAlign | null;
  /** A picture's corners in pixels (schema 2): null is square. */
  radius: number | null;
  /** A video's playback (schema 2), as the read view plays it. */
  playback: { autoplay: boolean; muted: boolean; loop: boolean; controls: boolean };
}
