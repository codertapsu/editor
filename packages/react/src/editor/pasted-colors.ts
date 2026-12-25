import { isChosenTextColor } from '@codertapsu/editor-core';

/** A run of words with its style: a browser writes one on each it copies off a page. */
const STYLED = /(<span\b[^>]*?\sstyle\s*=\s*)("[^"]*"|'[^']*')/gi;
/** The colour in it. Not `background-color`, nor one within a quoted font's name. */
const COLOR = /(^|;)\s*color\s*:([^;]+)/i;

/**
 * Pasted HTML without the colour of the page it was copied off: it is on
 * every word, though nobody gave it to them, and would go in as one chosen
 * (the light text of a dark page as blue). A colour somebody may have given
 * them stays.
 */
export function withoutPageColors(html: string): string {
  return html.replace(STYLED, (whole: string, before: string, quoted: string) => {
    const style = quoted.slice(1, -1);
    const color = COLOR.exec(style)?.[2];

    return color === undefined || isChosenTextColor(color)
      ? whole
      : `${before}${quoted[0]}${style.replace(COLOR, '$1')}${quoted[0]}`;
  });
}
