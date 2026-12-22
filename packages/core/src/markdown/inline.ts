import { decodeReferences, referenceAt } from './entities.js';
import { charAfter, charBefore, delimiterSides, isWhitespace, mentionTarget, type MentionTarget } from './syntax.js';

/**
 * The inline half of the reader: a block's text (a paragraph's, a heading's,
 * a table cell's) as a tree. marked lexes the blocks; this is ours because
 * its inline lexer takes quadratic time on unclosed delimiters (16 kB of
 * `*a ` takes over a second, 64 kB twenty) and reads raw HTML as markup.
 * This follows CommonMark's algorithm, which is linear: a delimiter stack for
 * emphasis and a bracket stack for links. On top of it come GFM's
 * strikethrough and bare-URL links, and `==highlight==`. HTML is text.
 */

export type EmphasisType = 'bold' | 'italic' | 'strike' | 'highlight';

export type Inline =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'break' }
  | { readonly type: EmphasisType; readonly children: readonly Inline[] }
  | {
      readonly type: 'link';
      readonly href: string;
      readonly title: string | null;
      readonly children: readonly Inline[];
    }
  | { readonly type: 'mention'; readonly target: MentionTarget; readonly children: readonly Inline[] }
  | { readonly type: 'image'; readonly src: string; readonly title: string | null; readonly alt: string };

/** A link reference definition, `[label]: address "title"`. */
export interface LinkDefinition {
  readonly href: string;
  readonly title: string | null;
}

/** Definitions by normalised label (see normalizeLabel). */
export type LinkDefinitions = ReadonlyMap<string, LinkDefinition>;

/** A label as references match it: case and runs of whitespace do not count. */
export function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

type NodeType = 'root' | 'text' | 'code' | 'break' | EmphasisType | 'link' | 'mention' | 'image';

/**
 * A node of the tree being built. Siblings are linked, so wrapping a run of
 * them in emphasis or a link moves each node once.
 */
class Node {
  parent: Node | null = null;
  prev: Node | null = null;
  next: Node | null = null;
  first: Node | null = null;
  last: Node | null = null;
  href = '';
  title: string | null = null;
  target: MentionTarget | null = null;

  constructor(
    readonly type: NodeType,
    public text = '',
    /** Text written as an escape or a character reference: never part of a bare URL. */
    readonly literal = false,
  ) {}

  append(child: Node): void {
    child.detach();
    child.parent = this;
    child.prev = this.last;
    if (this.last) {
      this.last.next = child;
    } else {
      this.first = child;
    }
    this.last = child;
  }

  /** Puts `sibling` right after this node. */
  insertAfter(sibling: Node): void {
    sibling.detach();
    sibling.parent = this.parent;
    sibling.prev = this;
    sibling.next = this.next;
    if (this.next) {
      this.next.prev = sibling;
    } else if (this.parent) {
      this.parent.last = sibling;
    }
    this.next = sibling;
  }

  detach(): void {
    if (this.prev) {
      this.prev.next = this.next;
    } else if (this.parent) {
      this.parent.first = this.next;
    }
    if (this.next) {
      this.next.prev = this.prev;
    } else if (this.parent) {
      this.parent.last = this.prev;
    }
    this.parent = null;
    this.prev = null;
    this.next = null;
  }
}

/** A run of `*`, `_`, `~` or `=` that may still open or close. */
interface Delimiter {
  readonly node: Node;
  readonly char: string;
  /** Characters of the run not used yet. */
  count: number;
  /** Characters of the run as written: CommonMark's rule of three reads it. */
  readonly length: number;
  readonly open: boolean;
  readonly close: boolean;
  prev: Delimiter | null;
  next: Delimiter | null;
}

/** A `[` or `![` waiting for its `]`. */
interface Bracket {
  readonly node: Node;
  readonly image: boolean;
  /** Where its text starts in the source. */
  readonly start: number;
  /** The delimiter on top of the stack when it opened: emphasis inside it stops there. */
  readonly delimiter: Delimiter | null;
  readonly prev: Bracket | null;
  /** False once a link closed after it: links do not hold links. */
  active: boolean;
  /** True when another bracket opened inside it: its text is then no reference label. */
  bracketAfter: boolean;
}

// Everything that is not the start of some syntax.
const PLAIN = /[^\n\\`*_~=[\]!<&]+/y;
const ESCAPABLE = /^[!-/:-@[-`{-~]$/;
// eslint-disable-next-line no-control-regex
const URI_AUTOLINK = /<([A-Za-z][A-Za-z0-9.+-]{1,31}:[^<>\u0000-\u0020]*)>/y;
const EMAIL_AUTOLINK =
  /<([A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)>/y;
const ESCAPE_OR_REFERENCE = /\\([!-/:-@[-`{-~])|&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/g;
// An address may nest parentheses this deep: a bound that keeps a run of `[a](` linear.
const MAX_PARENS = 32;
const MAX_LABEL = 999;

/** A link address or title as written: escapes and references read, nothing else. */
export function unescapeString(value: string): string {
  return value.replace(ESCAPE_OR_REFERENCE, (whole, escaped: string | undefined) =>
    escaped === undefined ? decodeReferences(whole) : escaped,
  );
}

/** Where each run of backticks starts, by its length: a code span closes on the next run of its own. */
function backtickRuns(source: string): Map<number, number[]> {
  const runs = new Map<number, number[]>();
  for (let index = source.indexOf('`'); index !== -1;) {
    let end = index;
    while (source.charCodeAt(end) === 96) {
      end += 1;
    }
    const starts = runs.get(end - index);
    if (starts) {
      starts.push(index);
    } else {
      runs.set(end - index, [index]);
    }
    index = source.indexOf('`', end);
  }
  return runs;
}

function emphasisOf(char: string, used: number): EmphasisType {
  if (char === '~') {
    return 'strike';
  }
  if (char === '=') {
    return 'highlight';
  }
  return used === 1 ? 'italic' : 'bold';
}

class InlineParser {
  private pos = 0;
  private readonly root = new Node('root');
  private delimiters: Delimiter | null = null;
  private brackets: Bracket | null = null;
  private runs: Map<number, number[]> | null = null;

  constructor(
    private readonly src: string,
    private readonly definitions: LinkDefinitions,
    private readonly breaks: boolean,
  ) {}

  parse(): Inline[] {
    while (this.pos < this.src.length) {
      this.step(this.src.charAt(this.pos));
    }
    this.processEmphasis(null);
    linkBareAddresses(this.root, '\n');
    return inlinesOf(this.root);
  }

  private add(node: Node): void {
    this.root.append(node);
  }

  private step(char: string): void {
    switch (char) {
      case '\n':
        this.lineEnd();
        break;
      case '\\':
        this.backslash();
        break;
      case '`':
        this.codeSpan();
        break;
      case '*':
      case '_':
      case '~':
      case '=':
        this.delimiterRun(char);
        break;
      case '[':
        this.openBracket(false);
        break;
      case '!':
        if (this.src.charAt(this.pos + 1) === '[') {
          this.openBracket(true);
        } else {
          this.pos += 1;
          this.add(new Node('text', '!'));
        }
        break;
      case ']':
        this.closeBracket();
        break;
      case '<':
        this.autolink();
        break;
      case '&':
        this.reference();
        break;
      default:
        this.plain();
    }
  }

  private plain(): void {
    PLAIN.lastIndex = this.pos;
    const text = PLAIN.exec(this.src)?.[0] ?? this.src.charAt(this.pos);
    this.pos += text.length;
    this.add(new Node('text', text));
  }

  private skipSpaces(): void {
    while (this.src.charAt(this.pos) === ' ' || this.src.charAt(this.pos) === '\t') {
      this.pos += 1;
    }
  }

  /**
   * A line end inside the block: a hard break after two spaces, or any
   * line end where they are all kept (`breaks`); else a soft one, which a
   * document holds as a space. Spaces around it go.
   */
  private lineEnd(): void {
    const last = this.root.last;
    let hard = this.breaks;
    if (last?.type === 'text' && !last.literal) {
      const value = last.text;
      let end = value.length;
      while (end > 0 && (value[end - 1] === ' ' || value[end - 1] === '\t')) {
        end -= 1;
      }
      // Two spaces right before the line end make it hard.
      hard ||= value.endsWith('  ');
      last.text = value.slice(0, end);
    }
    this.pos += 1;
    this.add(hard ? new Node('break') : new Node('text', ' '));
    this.skipSpaces();
  }

  private backslash(): void {
    const next = this.src.charAt(this.pos + 1);
    if (next === '\n') {
      this.pos += 2;
      this.add(new Node('break'));
      this.skipSpaces();
    } else if (ESCAPABLE.test(next)) {
      this.pos += 2;
      this.add(new Node('text', next, true));
    } else {
      this.pos += 1;
      this.add(new Node('text', '\\'));
    }
  }

  private codeSpan(): void {
    const start = this.pos;
    let end = start;
    while (this.src.charCodeAt(end) === 96) {
      end += 1;
    }
    const length = end - start;
    const close = this.closingRun(length, end);
    this.pos = end;
    if (close === -1) {
      this.add(new Node('text', this.src.slice(start, end)));
      return;
    }

    let code = this.src.slice(end, close).replace(/\n/g, ' ');
    // One space each side is padding, so that a span can start or end with a backtick.
    if (code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code)) {
      code = code.slice(1, -1);
    }
    this.pos = close + length;
    this.add(new Node('code', code));
  }

  /** Where the first run of exactly `length` backticks at or after `from` starts, or -1. */
  private closingRun(length: number, from: number): number {
    this.runs ??= backtickRuns(this.src);
    const starts = this.runs.get(length) ?? [];
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if ((starts[middle] ?? Infinity) < from) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return starts[low] ?? -1;
  }

  private delimiterRun(char: string): void {
    const start = this.pos;
    let end = start;
    while (this.src.charAt(end) === char) {
      end += 1;
    }
    const node = new Node('text', this.src.slice(start, end));
    this.pos = end;
    this.add(node);

    const length = end - start;
    // GFM strikes with one or two tildes; a highlight takes exactly two `=`.
    if ((char === '~' && length > 2) || (char === '=' && length !== 2)) {
      return;
    }
    const { open, close } = delimiterSides(char, charBefore(this.src, start), charAfter(this.src, end));
    if (!open && !close) {
      return;
    }
    const delimiter: Delimiter = { node, char, count: length, length, open, close, prev: this.delimiters, next: null };
    if (this.delimiters) {
      this.delimiters.next = delimiter;
    }
    this.delimiters = delimiter;
  }

  private removeDelimiter(delimiter: Delimiter): void {
    if (delimiter.prev) {
      delimiter.prev.next = delimiter.next;
    }
    if (delimiter.next) {
      delimiter.next.prev = delimiter.prev;
    } else {
      this.delimiters = delimiter.prev;
    }
  }

  /**
   * CommonMark's "process emphasis": each closer, left to right, takes the
   * nearest opener it can pair with above `bottom`. `floors` remembers where
   * a search found nothing, so no stretch is searched twice.
   */
  private processEmphasis(bottom: Delimiter | null): void {
    const floors = new Map<string, Delimiter | null>();
    let closer: Delimiter | null = null;
    for (let delimiter = this.delimiters; delimiter && delimiter !== bottom; delimiter = delimiter.prev) {
      closer = delimiter;
    }

    while (closer) {
      if (!closer.close) {
        closer = closer.next;
        continue;
      }
      const star = closer.char === '*' || closer.char === '_';
      const key = star ? `${closer.char}${closer.open ? 1 : 0}${closer.length % 3}` : `${closer.char}${closer.length}`;
      const floor = floors.has(key) ? (floors.get(key) ?? null) : bottom;

      let opener = closer.prev;
      while (opener && opener !== bottom && opener !== floor) {
        // The rule of three: `*a**b*` pairs the single stars, not a single with a double.
        const odd =
          star && (closer.open || opener.close) && closer.length % 3 !== 0 && (opener.length + closer.length) % 3 === 0;
        const fits = star ? !odd : opener.count === closer.count;
        if (opener.char === closer.char && opener.open && fits) {
          break;
        }
        opener = opener.prev;
      }

      if (!opener || opener === bottom || opener === floor) {
        floors.set(key, closer.prev);
        const next: Delimiter | null = closer.next;
        if (!closer.open) {
          this.removeDelimiter(closer);
        }
        closer = next;
        continue;
      }

      const used = star ? (opener.count >= 2 && closer.count >= 2 ? 2 : 1) : closer.count;
      opener.count -= used;
      closer.count -= used;
      opener.node.text = opener.node.text.slice(0, opener.count);
      closer.node.text = closer.node.text.slice(0, closer.count);

      const wrapper = new Node(emphasisOf(closer.char, used));
      for (let child = opener.node.next; child && child !== closer.node;) {
        const next: Node | null = child.next;
        wrapper.append(child);
        child = next;
      }
      opener.node.insertAfter(wrapper);
      // Whatever lay between them is text now.
      opener.next = closer;
      closer.prev = opener;

      if (opener.count === 0) {
        opener.node.detach();
        this.removeDelimiter(opener);
      }
      if (closer.count === 0) {
        const next: Delimiter | null = closer.next;
        closer.node.detach();
        this.removeDelimiter(closer);
        closer = next;
      }
    }

    while (this.delimiters && this.delimiters !== bottom) {
      this.removeDelimiter(this.delimiters);
    }
  }

  private openBracket(image: boolean): void {
    const node = new Node('text', image ? '![' : '[');
    this.pos += image ? 2 : 1;
    this.add(node);
    if (this.brackets) {
      this.brackets.bracketAfter = true;
    }
    this.brackets = {
      node,
      image,
      start: this.pos,
      delimiter: this.delimiters,
      prev: this.brackets,
      active: true,
      bracketAfter: false,
    };
  }

  /** Spaces and tabs, with at most one line end among them. */
  private spaces(): void {
    this.skipSpaces();
    if (this.src.charAt(this.pos) === '\n') {
      this.pos += 1;
      this.skipSpaces();
    }
  }

  private linkDestination(): string | null {
    const { src } = this;
    if (src.charAt(this.pos) === '<') {
      for (let index = this.pos + 1; index < src.length; index += 1) {
        const char = src.charAt(index);
        if (char === '\\' && ESCAPABLE.test(src.charAt(index + 1))) {
          index += 1;
        } else if (char === '>') {
          const address = src.slice(this.pos + 1, index);
          this.pos = index + 1;
          return unescapeString(address);
        } else if (char === '<' || char === '\n') {
          return null;
        }
      }
      return null;
    }

    let index = this.pos;
    let depth = 0;
    while (index < src.length) {
      const char = src.charAt(index);
      const code = src.charCodeAt(index);
      if (char === '\\' && ESCAPABLE.test(src.charAt(index + 1))) {
        index += 2;
      } else if (char === '(') {
        depth += 1;
        if (depth > MAX_PARENS) {
          return null;
        }
        index += 1;
      } else if (char === ')') {
        if (depth === 0) {
          break;
        }
        depth -= 1;
        index += 1;
      } else if (code <= 0x20 || code === 0x7f) {
        break;
      } else {
        index += 1;
      }
    }
    if (depth !== 0 || (index === this.pos && src.charAt(index) !== ')')) {
      return null;
    }
    const address = src.slice(this.pos, index);
    this.pos = index;
    return unescapeString(address);
  }

  private linkTitle(): string | null {
    const { src } = this;
    const open = src.charAt(this.pos);
    const close = open === '(' ? ')' : open === '"' || open === "'" ? open : '';
    if (!close) {
      return null;
    }
    for (let index = this.pos + 1; index < src.length; index += 1) {
      const char = src.charAt(index);
      if (char === '\\' && ESCAPABLE.test(src.charAt(index + 1))) {
        index += 1;
      } else if (char === close) {
        const title = src.slice(this.pos + 1, index);
        this.pos = index + 1;
        return unescapeString(title);
      } else if (open === '(' && char === '(') {
        return null;
      }
    }
    return null;
  }

  /** The length of the link label `[...]` at the position, brackets included, or 0. */
  private linkLabel(): number {
    const { src } = this;
    if (src.charAt(this.pos) !== '[') {
      return 0;
    }
    for (let index = this.pos + 1; index < src.length && index - this.pos <= MAX_LABEL + 1; index += 1) {
      const char = src.charAt(index);
      if (char === '\\' && ESCAPABLE.test(src.charAt(index + 1))) {
        index += 1;
      } else if (char === '[') {
        return 0;
      } else if (char === ']') {
        const length = index + 1 - this.pos;
        this.pos = index + 1;
        return length;
      }
    }
    return 0;
  }

  /**
   * The link a `]` closes: `(address "title")` after it, else a reference by
   * `[label]`, `[]` or its own text. Null when it closes none.
   */
  private linkAfter(opener: Bracket, closedAt: number): (LinkDefinition & { target: MentionTarget | null }) | null {
    const afterBracket = this.pos;
    if (this.src.charAt(this.pos) === '(') {
      this.pos += 1;
      this.spaces();
      const addressStart = this.pos;
      const href = this.linkDestination();
      if (href !== null) {
        const addressEnd = this.pos;
        this.spaces();
        // A title is set apart from the address by whitespace.
        const title = this.pos > addressEnd ? this.linkTitle() : null;
        this.spaces();
        if (this.src.charAt(this.pos) === ')') {
          this.pos += 1;
          // `[Ann](user:42)` exactly as written: no title, no escapes, no angle brackets.
          const target =
            opener.image || title !== null ? null : mentionTarget(this.src.slice(addressStart, addressEnd));
          return { href, title, target };
        }
      }
      this.pos = afterBracket;
    }

    if (this.definitions.size === 0) {
      return null;
    }
    const labelStart = this.pos;
    const length = this.linkLabel();
    let label: string | null = null;
    if (length > 2) {
      label = this.src.slice(labelStart + 1, labelStart + length - 1);
    } else if (!opener.bracketAfter) {
      label = this.src.slice(opener.start, closedAt);
    }
    const definition = label === null ? undefined : this.definitions.get(normalizeLabel(label));
    // A reference by the link's own text takes nothing after the `]`.
    if (!definition || length === 0) {
      this.pos = afterBracket;
    }
    return definition ? { ...definition, target: null } : null;
  }

  private closeBracket(): void {
    const closedAt = this.pos;
    this.pos += 1;
    const opener = this.brackets;
    const link = opener?.active ? this.linkAfter(opener, closedAt) : null;
    if (!opener || !link) {
      this.brackets = opener?.prev ?? null;
      this.add(new Node('text', ']'));
      return;
    }

    const node = new Node(opener.image ? 'image' : link.target ? 'mention' : 'link');
    node.href = link.href;
    node.title = link.title;
    node.target = link.target;
    for (let child = opener.node.next; child;) {
      const next: Node | null = child.next;
      node.append(child);
      child = next;
    }
    this.add(node);
    this.processEmphasis(opener.delimiter);
    this.brackets = opener.prev;
    opener.node.detach();

    if (!opener.image) {
      // Brackets before this link can no longer make one; once one is
      // inactive, all before it are too.
      for (let bracket = this.brackets; bracket; bracket = bracket.prev) {
        if (!bracket.image) {
          if (!bracket.active) {
            break;
          }
          bracket.active = false;
        }
      }
    }
  }

  private autolink(): void {
    for (const [pattern, email] of [
      [URI_AUTOLINK, false],
      [EMAIL_AUTOLINK, true],
    ] as const) {
      pattern.lastIndex = this.pos;
      const match = pattern.exec(this.src);
      const address = match?.[1];
      if (match && address !== undefined) {
        const node = new Node('link');
        node.href = email ? `mailto:${address}` : address;
        node.append(new Node('text', address, true));
        this.pos += match[0].length;
        this.add(node);
        return;
      }
    }
    this.pos += 1;
    this.add(new Node('text', '<'));
  }

  private reference(): void {
    const reference = referenceAt(this.src, this.pos);
    if (reference) {
      this.pos += reference.length;
      this.add(new Node('text', reference.text, true));
    } else {
      this.pos += 1;
      this.add(new Node('text', '&'));
    }
  }
}

// GFM's bare links: `www.` or `http(s)://`, then a domain, then anything up to a space or `<`.
const URL_START = /https?:\/\/|www\./gi;
const DOMAIN = /[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*/uy;
const URL_PATH = /[^\s<]*/y;
const EMAIL_LOCAL = /[A-Za-z0-9._+-]/;
const EMAIL_DOMAIN = /[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/y;
const TRAILING_PUNCTUATION = '?!.,:*_~';

/** GFM: a bare link starts a line, follows whitespace, or follows `*`, `_`, `~` or `(`. */
function opensBareUrl(before: string): boolean {
  return isWhitespace(before) || '*_~('.includes(before);
}

/** `url` without what GFM leaves out of a bare link's end: punctuation, a closing parenthesis too many, `&name;`. */
function trimBareUrl(url: string): string {
  let end = url.length;
  let open = 0;
  let close = 0;
  for (const char of url) {
    if (char === '(') {
      open += 1;
    } else if (char === ')') {
      close += 1;
    }
  }
  for (;;) {
    const char = url.charAt(end - 1);
    if (TRAILING_PUNCTUATION.includes(char) && char !== '') {
      end -= 1;
    } else if (char === ')' && close > open) {
      close -= 1;
      end -= 1;
    } else if (char === ';') {
      let start = end - 1;
      while (start > 0 && /[A-Za-z0-9]/.test(url.charAt(start - 1))) {
        start -= 1;
      }
      if (start < end - 1 && url.charAt(start - 1) === '&') {
        end = start - 1;
      } else {
        break;
      }
    } else {
      break;
    }
  }
  return url.slice(0, end);
}

interface Address {
  readonly start: number;
  readonly end: number;
}

/**
 * A bare link's domain: where it starts and ends, where its last dot is (or
 * -1), and whether `_` is in its last label or in its last two.
 */
interface Domain {
  readonly start: number;
  readonly end: number;
  readonly lastDot: number;
  readonly underscoreInLast: boolean;
  readonly underscoreInLastTwo: boolean;
}

/**
 * The domain at `start`. One that starts after a dot of `known` is the rest
 * of it: it ends where `known` ends and has its last labels. So a run of
 * `www.` labels is read once, not again for each `www.` in it.
 */
function readDomain(text: string, start: number, known: Domain | null): Domain | null {
  if (known && start > known.start && start < known.end && text.charAt(start - 1) === '.') {
    return known;
  }
  DOMAIN.lastIndex = start;
  const domain = DOMAIN.exec(text)?.[0];
  if (!domain) {
    return null;
  }
  const lastDot = domain.lastIndexOf('.');
  const dotBefore = lastDot < 0 ? -1 : domain.lastIndexOf('.', lastDot - 1);
  return {
    start,
    end: start + domain.length,
    lastDot: lastDot < 0 ? -1 : start + lastDot,
    underscoreInLast: domain.includes('_', lastDot + 1),
    underscoreInLastTwo: domain.includes('_', dotBefore + 1),
  };
}

/** The first bare URL in `text` at or after `from`. */
function bareUrl(text: string, from: number, before: string): Address | null {
  let known: Domain | null = null;
  URL_START.lastIndex = from;
  for (let match = URL_START.exec(text); match; match = URL_START.exec(text)) {
    const start = match.index;
    URL_START.lastIndex = start + 1;
    if (!opensBareUrl(start === 0 ? before : charBefore(text, start))) {
      continue;
    }
    const www = match[0].toLowerCase() === 'www.';
    const domainStart = start + match[0].length;
    const domain = readDomain(text, domainStart, known);
    if (!domain) {
      continue;
    }
    known = domain;
    // At least one dot after `http://`, and no `_` in the last two labels.
    const dotted = domain.lastDot >= domainStart;
    if (!(www || dotted) || (dotted ? domain.underscoreInLastTwo : domain.underscoreInLast)) {
      continue;
    }
    // A domain that passes ends in a letter, a digit or `-`, which trimming
    // never takes, so the link is found here: a call reads one path at most.
    URL_PATH.lastIndex = domain.end;
    const path = URL_PATH.exec(text)?.[0] ?? '';
    const url = trimBareUrl(text.slice(start, domain.end + path.length));
    if (url.length > match[0].length) {
      return { start, end: start + url.length };
    }
  }
  return null;
}

/** The first bare email address in `text` at or after `from`, its local part starting no earlier than `floor`. */
function bareEmail(text: string, from: number, floor: number): Address | null {
  for (let at = text.indexOf('@', from); at !== -1; at = text.indexOf('@', at + 1)) {
    let start = at;
    while (start > floor && EMAIL_LOCAL.test(text.charAt(start - 1))) {
      start -= 1;
    }
    EMAIL_DOMAIN.lastIndex = at + 1;
    let domain = EMAIL_DOMAIN.exec(text)?.[0] ?? '';
    if (domain.endsWith('.')) {
      domain = domain.slice(0, -1);
    }
    if (start < at && domain.includes('.') && !/[-_]$/.test(domain)) {
      return { start, end: at + 1 + domain.length };
    }
  }
  return null;
}

/** Splits a run of plain text into text and the bare links GFM finds in it. */
function splitBareLinks(node: Node, before: string): void {
  const { text } = node;
  if (!text.includes('.')) {
    return;
  }
  const parts: Node[] = [];
  let cursor = 0;
  // A search is only repeated once the link it found is behind the cursor:
  // otherwise each link would make the other search read the rest again.
  let url: Address | null | undefined;
  let email: Address | null | undefined;
  for (;;) {
    if (url === undefined || (url && url.start < cursor)) {
      url = bareUrl(text, cursor, cursor === 0 ? before : charBefore(text, cursor));
    }
    if (email === undefined || (email && email.start < cursor)) {
      email = bareEmail(text, cursor, cursor);
    }
    const found = url && (!email || url.start <= email.start) ? url : email;
    if (!found) {
      break;
    }
    if (found.start > cursor) {
      parts.push(new Node('text', text.slice(cursor, found.start)));
    }
    const link = new Node('link');
    link.href = text.slice(found.start, found.end);
    link.append(new Node('text', link.href, true));
    parts.push(link);
    cursor = found.end;
  }
  if (parts.length === 0) {
    return;
  }
  if (cursor < text.length) {
    parts.push(new Node('text', text.slice(cursor)));
  }
  let previous = node;
  for (const part of parts) {
    previous.insertAfter(part);
    previous = part;
  }
  node.detach();
}

/** The last character a node ends with in the source, as far as a bare link cares. */
function lastCharOf(node: Node | null): string {
  if (!node || node.type === 'break') {
    return '\n';
  }
  if (node.type === 'text') {
    return node.text ? charBefore(node.text, node.text.length) : lastCharOf(node.prev);
  }
  // Emphasis ends with its delimiter; a code span, a link or an image with punctuation that is not one.
  return node.type === 'code' || node.type === 'link' || node.type === 'mention' || node.type === 'image' ? '`' : '*';
}

/** Finds GFM's bare links in the plain text of `container`, outside links. */
function linkBareAddresses(container: Node, before: string): void {
  for (let child = container.first; child;) {
    if (child.type === 'text' && !child.literal) {
      // Plain text split up by syntax that turned out to be text reads as one run.
      while (child.next?.type === 'text' && !child.next.literal) {
        child.text += child.next.text;
        child.next.detach();
      }
      const next: Node | null = child.next;
      splitBareLinks(child, child.prev ? lastCharOf(child.prev) : before);
      child = next;
      continue;
    }
    if (child.type === 'bold' || child.type === 'italic' || child.type === 'strike' || child.type === 'highlight') {
      linkBareAddresses(child, '*');
    }
    child = child.next;
  }
}

function inlinesOf(container: Node): Inline[] {
  const inlines: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) {
      inlines.push({ type: 'text', text });
      text = '';
    }
  };
  for (let child = container.first; child; child = child.next) {
    if (child.type === 'text') {
      text += child.text;
      continue;
    }
    flush();
    switch (child.type) {
      case 'code':
        inlines.push({ type: 'code', text: child.text });
        break;
      case 'break':
        inlines.push({ type: 'break' });
        break;
      case 'link':
        inlines.push({ type: 'link', href: child.href, title: child.title, children: inlinesOf(child) });
        break;
      case 'mention':
        if (child.target) {
          inlines.push({ type: 'mention', target: child.target, children: inlinesOf(child) });
        }
        break;
      case 'image':
        inlines.push({ type: 'image', src: child.href, title: child.title, alt: plainText(inlinesOf(child)) });
        break;
      case 'root':
        break;
      default:
        inlines.push({ type: child.type, children: inlinesOf(child) });
    }
  }
  flush();
  return inlines;
}

/** The words of inline content without its syntax: an image's alt text, a mention's name. */
export function plainText(inlines: readonly Inline[]): string {
  let text = '';
  for (const inline of inlines) {
    if (inline.type === 'text' || inline.type === 'code') {
      text += inline.text;
    } else if (inline.type === 'break') {
      text += ' ';
    } else if (inline.type === 'image') {
      text += inline.alt;
    } else {
      text += plainText(inline.children);
    }
  }
  return text;
}

/** `text` without the spaces and tabs at either end, which belong to no line. */
function trimSpaces(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && (text[start] === ' ' || text[start] === '\t' || text[start] === '\n')) {
    start += 1;
  }
  while (end > start && (text[end - 1] === ' ' || text[end - 1] === '\t' || text[end - 1] === '\n')) {
    end -= 1;
  }
  return text.slice(start, end);
}

const NO_DEFINITIONS: LinkDefinitions = new Map();

/** A block's inline Markdown as a tree; `breaks` keeps each line end in it as a line break. */
export function parseInline(source: string, definitions: LinkDefinitions = NO_DEFINITIONS, breaks = false): Inline[] {
  return new InlineParser(trimSpaces(source), definitions, breaks).parse();
}
