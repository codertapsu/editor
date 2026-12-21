/**
 * Character references in Markdown text: `&amp;`, `&#233;`, `&#xE9;`.
 * Numeric references are read in full. Named ones are read from the list
 * below, the names people and tools actually write; HTML defines two
 * thousand more, and a name not listed here stays as written rather than
 * shipping all of them to every reader.
 */
const NAMED = new Map(
  Object.entries({
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: '\u00a0',
    ensp: '\u2002',
    emsp: '\u2003',
    thinsp: '\u2009',
    zwnj: '\u200c',
    zwj: '\u200d',
    shy: '\u00ad',
    ndash: '\u2013',
    mdash: '\u2014',
    minus: '\u2212',
    hellip: '\u2026',
    lsquo: '\u2018',
    rsquo: '\u2019',
    sbquo: '\u201a',
    ldquo: '\u201c',
    rdquo: '\u201d',
    bdquo: '\u201e',
    laquo: '\u00ab',
    raquo: '\u00bb',
    lsaquo: '\u2039',
    rsaquo: '\u203a',
    bull: '\u2022',
    middot: '\u00b7',
    prime: '\u2032',
    Prime: '\u2033',
    dagger: '\u2020',
    Dagger: '\u2021',
    permil: '\u2030',
    copy: '\u00a9',
    reg: '\u00ae',
    trade: '\u2122',
    deg: '\u00b0',
    plusmn: '\u00b1',
    times: '\u00d7',
    divide: '\u00f7',
    micro: '\u00b5',
    para: '\u00b6',
    sect: '\u00a7',
    cent: '\u00a2',
    pound: '\u00a3',
    yen: '\u00a5',
    euro: '\u20ac',
    curren: '\u00a4',
    iexcl: '\u00a1',
    iquest: '\u00bf',
    frac12: '\u00bd',
    frac14: '\u00bc',
    frac34: '\u00be',
    sup1: '\u00b9',
    sup2: '\u00b2',
    sup3: '\u00b3',
    larr: '\u2190',
    uarr: '\u2191',
    rarr: '\u2192',
    darr: '\u2193',
    harr: '\u2194',
    lArr: '\u21d0',
    rArr: '\u21d2',
    hArr: '\u21d4',
    le: '\u2264',
    ge: '\u2265',
    ne: '\u2260',
    asymp: '\u2248',
    equiv: '\u2261',
    infin: '\u221e',
    check: '\u2713',
    cross: '\u2717',
    star: '\u2606',
    starf: '\u2605',
    hearts: '\u2665',
  }),
);

const REFERENCE = /&(?:#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7})|([A-Za-z][A-Za-z0-9]{1,31}));/y;
const REFERENCES = /&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/g;

function fromCodePoint(point: number): string {
  // Nothing, a surrogate half or past Unicode: the replacement character, as CommonMark says.
  const valid = point > 0 && point <= 0x10ffff && (point < 0xd800 || point > 0xdfff);
  return String.fromCodePoint(valid ? point : 0xfffd);
}

export interface Reference {
  /** The character(s) it stands for. */
  readonly text: string;
  /** How many characters of the source it takes. */
  readonly length: number;
}

/** The reference that starts at `index` in `source`, or null where `&` is just an ampersand. */
export function referenceAt(source: string, index: number): Reference | null {
  REFERENCE.lastIndex = index;
  const match = REFERENCE.exec(source);
  if (!match) {
    return null;
  }
  const [whole, hex, decimal, name] = match;
  if (hex !== undefined) {
    return { text: fromCodePoint(parseInt(hex, 16)), length: whole.length };
  }
  if (decimal !== undefined) {
    return { text: fromCodePoint(Number(decimal)), length: whole.length };
  }
  const text = name === undefined ? undefined : NAMED.get(name);
  return text === undefined ? null : { text, length: whole.length };
}

/** `value` with every reference it holds read: link addresses, titles, a summary's title. */
export function decodeReferences(value: string): string {
  return value.replace(REFERENCES, (whole) => referenceAt(whole, 0)?.text ?? whole);
}
