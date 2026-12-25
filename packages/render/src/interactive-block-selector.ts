/**
 * What the read view's lazy chunk (interactive-blocks) wires up: a video, a
 * sound file, a table of contents' entry, tabs, a carousel, a picture (which
 * opens in the picture viewer), a chip (which says what it points at now), a
 * link alone on its line (which becomes a card).
 * The component loads the chunk only for content that has one.
 */
export const INTERACTIVE_BLOCKS = [
  'video.zdoc-video',
  'audio.zdoc-audio',
  '.zdoc-toc__entry',
  '.zdoc-tabs',
  '.zdoc-carousel',
  'img.zdoc-image',
  '[class*="zdoc-ref-"]',
  '.zdoc-link-alone',
].join(', ');
