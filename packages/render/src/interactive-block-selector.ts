/**
 * What the read view's lazy chunk (interactive-blocks) wires up: a video, a
 * sound file, a table of contents' entry, tabs, a carousel, a picture (which
 * opens in the picture viewer). The component loads the chunk only for
 * content that has one.
 */
export const INTERACTIVE_BLOCKS = [
  'video.zdoc-video',
  'audio.zdoc-audio',
  '.zdoc-toc__entry',
  '.zdoc-tabs',
  '.zdoc-carousel',
  'img.zdoc-image',
].join(', ');
