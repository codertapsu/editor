import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { lowerDoc } from '../convert/lower.js';
import { toValidDoc } from '../convert/sanitize.js';
import { isZdocEnvelope } from '../envelope.js';
import type { RenderableDoc } from '../render/html.js';
import { safeHref, safeMediaSrc, shortString } from '../safety.js';
import { embedSrc } from '../schema/embeds.js';
import { withLinkHrefs } from '../schema/link-hrefs.js';
import {
  alertOf,
  charAfter,
  charBefore,
  codeLanguage,
  delimiterSides,
  isCalendarDate,
  isPunctuation,
  isWhitespace,
  mentionTarget,
  type MentionTarget,
} from './syntax.js';

export interface MarkdownExportOptions {
  /**
   * How chips (mention nodes) are written. `'link'`, the default, writes
   * each as a link to `kind:id` (`[Ann](user:42)`), which markdownToDoc
   * reads back as the chip where its `chips` option lets it in: for
   * Markdown that comes back to the app. `'text'` writes each as a reader
   * sees it, for Markdown that leaves the app (a copy, a file), where a link
   * to `kind:id` leads nowhere: a date chip as its label, or as its day
   * (`YYYY-MM-DD`) when it has none; any other chip as `@` and its label,
   * or as nothing when it has none, as the sanitiser writes a chip as text.
   * That text is escaped as any other text is, and keeps the chip's marks.
   */
  chips?: 'link' | 'text';
}

/**
 * The writer. Whatever it writes, markdownToDoc reads back as the same
 * document wherever Markdown can say it, so text is escaped wherever it
 * could be read as syntax, and no more than that: `*`, `[`, `<` and
 * friends always; `#`, `-`, `>`, `1.` at the start of a line; `_` and `=`
 * where they could pair; bare URLs and email addresses, which GFM would
 * link. Everything Markdown cannot say is dropped and its text kept.
 */

/**
 * The JSON of what docToHtml takes; render/html's own copy would load the
 * static renderer. Anything else (null too) goes on to be repaired.
 */
function docJson(input: RenderableDoc): unknown {
  if (isZdocEnvelope(input)) {
    return input.doc;
  }
  const node = input as ProseMirrorNode | null;
  return typeof node?.toJSON === 'function' ? node.toJSON() : input;
}

type MarkName = 'link' | 'bold' | 'italic' | 'strike' | 'highlight';

interface WrittenMark {
  readonly name: MarkName;
  /** Equal for marks written the same way: all highlights are `==`, whatever their colour. */
  readonly key: string;
  readonly href?: string;
  readonly title?: string | null;
}

/** Outermost first when two marks start and end together. */
const PRIORITY: Readonly<Record<MarkName, number>> = { link: 0, bold: 1, italic: 2, strike: 3, highlight: 4 };

/** A run of inline content with one set of marks. */
interface Piece {
  readonly kind: 'text' | 'space' | 'code' | 'break' | 'mention';
  readonly text: string;
  readonly marks: readonly WrittenMark[];
  readonly target?: MentionTarget;
}

/** A piece of output: escaped text a fix may re-encode, an emphasis run, or other syntax. */
interface Chunk {
  text: string;
  readonly plain: boolean;
  readonly delimiter?: { readonly char: string; readonly open: boolean };
}

interface InlineOptions {
  /** A paragraph's lines, where `#`, `-`, `>` and `1.` would start a block. */
  readonly block: boolean;
  /** One line only (a heading, a table cell): breaks become spaces. */
  readonly singleLine: boolean;
}

function writtenMarks(marks: JSONContent['marks']): { marks: WrittenMark[]; code: boolean } {
  const written: WrittenMark[] = [];
  let code = false;
  for (const mark of marks ?? []) {
    switch (mark.type) {
      case 'bold':
      case 'italic':
      case 'strike':
      case 'highlight':
        written.push({ name: mark.type, key: mark.type });
        break;
      case 'link': {
        const href = safeHref(mark.attrs?.['href']);
        const title = shortString(mark.attrs?.['title']);
        if (href) {
          written.push({ name: 'link', key: `link ${href} ${title ?? ''}`, href, title });
        }
        break;
      }
      case 'code':
        code = true;
        break;
      default:
      // Underline and text colour have no Markdown: their text stays, plain.
    }
  }
  return { marks: written, code };
}

const EMPHASIS = new Set<MarkName>(['bold', 'italic', 'strike', 'highlight']);

/** A chip's label as it is written, its whitespace one space; null when it has none. */
function chipLabel(node: JSONContent): string | null {
  return shortString(node.attrs?.['label'])?.replace(/\s+/g, ' ') ?? null;
}

/**
 * A chip as a reader sees it (MarkdownExportOptions.chips): a date chip as
 * its label, else its day; any other as `@` and its label. Empty when it
 * says nothing: a chip with no label, a date chip whose id is no day.
 */
function chipText(node: JSONContent): string {
  const label = chipLabel(node);
  if (node.attrs?.['kind'] === 'date') {
    const day = node.attrs['id'];
    return label ?? (typeof day === 'string' && isCalendarDate(day) ? day : '');
  }
  return label ? `@${label}` : '';
}

/**
 * The content with every chip as its text (chipText), a text node with the
 * chip's marks, so that the writer escapes it as it escapes any text. A chip
 * whose text is empty leaves nothing.
 */
function withChipsAsText(node: JSONContent): JSONContent {
  if (!node.content) {
    return node;
  }
  return {
    ...node,
    content: node.content.flatMap((child): JSONContent[] => {
      if (child.type !== 'mention') {
        return [withChipsAsText(child)];
      }
      const text = chipText(child);
      return text ? [{ type: 'text', text, ...(child.marks ? { marks: child.marks } : {}) }] : [];
    }),
  };
}

/** Inline content as pieces, whitespace at the edges of text split off. */
function piecesOf(content: readonly JSONContent[]): Piece[] {
  const pieces: Piece[] = [];
  for (const node of content) {
    const { marks, code } = writtenMarks(node.marks);
    if (node.type === 'text') {
      // A line end inside text is not one Markdown keeps; it reads as a space.
      const text = (node.text ?? '').replace(/\r\n?|\n/g, ' ');
      if (code) {
        pieces.push({ kind: 'code', text, marks });
        continue;
      }
      let start = 0;
      let end = text.length;
      while (start < end && isWhitespace(charAfter(text, start))) {
        start += charAfter(text, start).length;
      }
      while (end > start && isWhitespace(charBefore(text, end))) {
        end -= charBefore(text, end).length;
      }
      if (start > 0) {
        pieces.push({ kind: 'space', text: text.slice(0, start), marks });
      }
      if (end > start) {
        pieces.push({ kind: 'text', text: text.slice(start, end), marks });
      }
      if (end < text.length && end >= start) {
        pieces.push({ kind: 'space', text: text.slice(Math.max(start, end)), marks });
      }
    } else if (node.type === 'hardBreak') {
      pieces.push({ kind: 'break', text: '', marks });
    } else if (node.type === 'mention') {
      const label = chipLabel(node);
      const id = typeof node.attrs?.['id'] === 'string' ? node.attrs['id'] : '';
      const kind = typeof node.attrs?.['kind'] === 'string' ? node.attrs['kind'] : 'user';
      const target = mentionTarget(`${kind}:${id}`);
      // A mention is a link of its own; one that cannot be written as one is its chip's text.
      const unlinked = marks.filter((mark) => mark.name !== 'link');
      if (target) {
        pieces.push({ kind: 'mention', text: label ?? id, marks: unlinked, target });
      } else {
        pieces.push({ kind: 'text', text: `@${label ?? ''}`, marks });
      }
    }
  }
  return pieces;
}

/** Text that is not whitespace, a code span, a mention: what emphasis may start and end on. */
const solid = (piece: Piece) => piece.kind !== 'space' && piece.kind !== 'break';

/**
 * For each piece, the emphasis marks that some solid piece carries earlier
 * in the same unbroken run of that mark.
 */
function solidBefore(pieces: readonly Piece[]): Set<string>[] {
  const found: Set<string>[] = [];
  let seen = new Set<string>();
  for (const piece of pieces) {
    const keys = piece.marks.filter((mark) => EMPHASIS.has(mark.name)).map((mark) => mark.key);
    found.push(new Set(keys.filter((key) => seen.has(key))));
    seen = new Set(keys.filter((key) => seen.has(key) || solid(piece)));
  }
  return found;
}

/**
 * Emphasis cannot start or end with whitespace in Markdown: whitespace and
 * breaks keep a bold, italic, strike or highlight only where it runs on
 * past them, unbroken, to solid text on both sides.
 */
function settleEdges(pieces: readonly Piece[]): Piece[] {
  const before = solidBefore(pieces);
  const after = solidBefore([...pieces].reverse()).reverse();
  return pieces.map((piece, index) =>
    solid(piece)
      ? piece
      : {
          ...piece,
          marks: piece.marks.filter(
            (mark) => !EMPHASIS.has(mark.name) || (before[index]?.has(mark.key) && after[index]?.has(mark.key)),
          ),
        },
  );
}

/** A piece and an emphasis mark of it that a delimiter would meet on whitespace. */
interface Misplaced {
  readonly index: number;
  readonly key: string;
}

function withoutMarks(pieces: readonly Piece[], misplaced: readonly Misplaced[]): Piece[] {
  const dropped = new Set(misplaced.map(({ index, key }) => `${index.toString()} ${key}`));
  return pieces.map((piece, index) => ({
    ...piece,
    marks: piece.marks.filter((mark) => !dropped.has(`${index.toString()} ${mark.key}`)),
  }));
}

const ALWAYS_ESCAPED = new Set(['\\', '`', '*', '[', ']', '<', '~']);
/**
 * What JavaScript's trim() takes off, NBSP and the other Unicode spaces
 * included: marked trims headings, table cells and a list's last item so,
 * and Markdown keeps no spaces at the edges of a line anyway.
 */
const TRIMMED = /^\s$/;
// `=` is not here: an `=` at the edge of text is escaped anyway.
const BLOCK_START = new Set(['#', '>', '-', '+', ':', '|']);
const ENTITY_AFTER = /^&(?:#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/;
const EMAIL_CHAR = /[A-Za-z0-9._+-]/;
const DOMAIN_CHAR = /[A-Za-z0-9_-]/;

/** Neither whitespace nor punctuation: where `_` stays text, and what a delimiter fix re-encodes. */
function isWordChar(char: string): boolean {
  return char !== '' && !isWhitespace(char) && !isPunctuation(char);
}

const encode = (char: string) => `&#${(char.codePointAt(0) ?? 0xfffd).toString()};`;

/**
 * Text as Markdown that reads back as exactly this text. `lineStart`: the
 * text starts a line. `linked`: it is a link's text, where GFM links nothing.
 */
function escapeText(text: string, lineStart: boolean, linked: boolean, options: InlineOptions): string {
  let out = '';
  let index = 0;

  if (lineStart) {
    // Spaces that start a line are not kept: written as references they are.
    while (index < text.length && TRIMMED.test(text.charAt(index))) {
      out += encode(text.charAt(index));
      index += 1;
    }
    const rest = text.slice(index);
    if (options.block && index === 0) {
      const number = /^\d{1,9}(?=[.)])/.exec(rest);
      if (number) {
        // `1.` and `1)` start an ordered list.
        out += `${number[0]}\\`;
        index += number[0].length;
      } else if (BLOCK_START.has(rest.charAt(0))) {
        out += '\\';
      }
    }
  }

  for (; index < text.length; index += 1) {
    const char = text.charAt(index);
    const before = text.charAt(index - 1);
    const after = text.charAt(index + 1);
    if (ALWAYS_ESCAPED.has(char)) {
      out += `\\${char}`;
    } else if (char === '_') {
      // Inside a word `_` neither opens nor closes: snake_case stays as written.
      out += isWordChar(before) && isWordChar(after) ? '_' : '\\_';
    } else if (char === '=') {
      // Two `=` could open or close a highlight, and an edge could meet another `=`.
      out += before === '=' || after === '=' || index === 0 || index === text.length - 1 ? '\\=' : '=';
    } else if (char === '&') {
      out += ENTITY_AFTER.test(text.slice(index, index + 40)) ? '\\&' : '&';
    } else if (char === '\t') {
      out += '&#9;';
    } else if (
      !linked &&
      char === ':' &&
      after === '/' &&
      /(?:https?|ftp)$/i.test(text.slice(Math.max(0, index - 5), index))
    ) {
      out += '\\:';
    } else if (!linked && char === '.' && /(?:^|[^A-Za-z0-9])www$/i.test(text.slice(Math.max(0, index - 4), index))) {
      out += '\\.';
    } else if (!linked && char === '@' && EMAIL_CHAR.test(before) && DOMAIN_CHAR.test(after)) {
      out += '\\@';
    } else {
      out += char;
    }
  }
  return out;
}

/** An address for `(...)`: bare when it can be, else in angle brackets. */
function destination(url: string): string {
  let depth = 0;
  let balanced = true;
  for (const char of url) {
    depth += char === '(' ? 1 : char === ')' ? -1 : 0;
    // The reader follows parentheses 32 deep; deeper ones go in angle brackets.
    balanced &&= depth >= 0 && depth <= 32;
  }
  const escaped = url.replace(/\\/g, '\\\\').replace(/&(?=#?[A-Za-z0-9]+;)/g, '\\&');
  if (url.length > 0 && balanced && depth === 0 && !/[\s<>]/.test(url)) {
    return escaped;
  }
  return `<${escaped.replace(/[<>]/g, '\\$&')}>`;
}

function linkTail(href: string, title: string | null | undefined): string {
  const quoted = title
    ? ` "${title
        .replace(/\s+/g, ' ')
        .replace(/[\\"]/g, '\\$&')
        .replace(/&(?=#?[A-Za-z0-9]+;)/g, '\\&')}"`
    : '';
  return `](${destination(href)}${quoted})`;
}

/** A code span whose fence no backtick run inside it matches. */
function codeSpan(code: string): string {
  let longest = 0;
  for (const run of code.match(/`+/g) ?? []) {
    longest = Math.max(longest, run.length);
  }
  const fence = '`'.repeat(longest + 1);
  // One space of padding each side is taken off again, so text can start or end with a backtick.
  const pad =
    code.startsWith('`') || code.endsWith('`') || (code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code));
  return pad ? `${fence} ${code} ${fence}` : `${fence}${code}${fence}`;
}

const lastChar = (chunk: Chunk | undefined) => (chunk ? charBefore(chunk.text, chunk.text.length) : '\n');
const firstChar = (chunk: Chunk | undefined) => (chunk ? charAfter(chunk.text, 0) : '\n');

/**
 * A delimiter may sit where CommonMark will not let it open or close:
 * `**a.**b`, where the closing run follows punctuation and precedes a
 * letter. Writing that letter as a character reference makes the run
 * close, and reads back as the same letter. Each fix can only break a
 * delimiter on the other side of a one-character chunk, so those are
 * checked again.
 */
function fixFlanking(chunks: Chunk[]): void {
  const pending = chunks.flatMap((chunk, index) => (chunk.delimiter ? [index] : []));
  const recheck = (index: number) => {
    if (chunks[index]?.delimiter) {
      pending.push(index);
    }
  };
  while (pending.length > 0) {
    const index = pending.pop() ?? 0;
    const delimiter = chunks[index]?.delimiter;
    if (!delimiter) {
      continue;
    }
    const previous = chunks[index - 1];
    const next = chunks[index + 1];
    const sides = delimiterSides(delimiter.char, lastChar(previous), firstChar(next));
    if (delimiter.open && !sides.open && previous?.plain && isWordChar(lastChar(previous))) {
      const char = lastChar(previous);
      previous.text = previous.text.slice(0, -char.length) + encode(char);
      recheck(index - 2);
      pending.push(index);
    } else if (!delimiter.open && !sides.close && next?.plain && isWordChar(firstChar(next))) {
      const char = firstChar(next);
      next.text = encode(char) + next.text.slice(char.length);
      recheck(index + 2);
      pending.push(index);
    }
  }
}

/** How far each mark of each piece runs on, counting that piece: the longer a mark runs, the further out it opens. */
function runLengths(pieces: readonly Piece[]): Map<string, number>[] {
  const runs: Map<string, number>[] = new Array<Map<string, number>>(pieces.length);
  for (let index = pieces.length - 1; index >= 0; index -= 1) {
    const lengths = new Map<string, number>();
    for (const mark of pieces[index]?.marks ?? []) {
      lengths.set(mark.key, 1 + (runs[index + 1]?.get(mark.key) ?? 0));
    }
    runs[index] = lengths;
  }
  return runs;
}

interface OpenMark {
  readonly mark: WrittenMark;
  readonly char: string;
}

/**
 * Pieces as chunks of Markdown. Marks nest by how far they run: one that
 * runs on further opens further out, and one already open closes and opens
 * again inside a mark that outlasts it, where both sides are solid enough
 * for that. Text between two changes of marks is escaped as one. Reports
 * each emphasis delimiter that met whitespace.
 */
function emitInline(pieces: readonly Piece[], options: InlineOptions): { chunks: Chunk[]; misplaced: Misplaced[] } {
  const runs = runLengths(pieces);
  const chunks: Chunk[] = [];
  const misplaced: Misplaced[] = [];
  let open: OpenMark[] = [];
  let lineStart = true;
  let text = '';

  const push = (chunk: Chunk) => {
    if (chunk.text) {
      chunks.push(chunk);
      lineStart = false;
    }
  };
  const flush = () => {
    if (text) {
      const linked = open.some((entry) => entry.mark.name === 'link');
      push({ text: escapeText(text, lineStart, linked, options), plain: true });
      text = '';
    }
  };
  /** Any other chunk, after the text before it. */
  const emit = (chunk: Chunk) => {
    flush();
    const last = chunks.at(-1);
    // A `!` just before a link's `[` would make it an image.
    if (chunk.text.startsWith('[') && last?.plain && last.text.endsWith('!')) {
      last.text = `${last.text.slice(0, -1)}\\!`;
    }
    push(chunk);
  };
  const close = (entry: OpenMark, after: number) => {
    if (entry.mark.name === 'link') {
      emit({ text: linkTail(entry.mark.href ?? '', entry.mark.title), plain: false });
      return;
    }
    const before = pieces[after];
    if (before && !solid(before)) {
      misplaced.push({ index: after, key: entry.mark.key });
    }
    emit({ text: entry.char, plain: false, delimiter: { char: entry.char.charAt(0), open: false } });
  };

  pieces.forEach((piece, index) => {
    const lengths = runs[index];
    const place = (key: string) => {
      const at = open.findIndex((entry) => entry.mark.key === key);
      return at < 0 ? open.length : at;
    };
    const sorted = [...piece.marks].sort(
      (a, b) =>
        (lengths?.get(b.key) ?? 0) - (lengths?.get(a.key) ?? 0) ||
        place(a.key) - place(b.key) ||
        PRIORITY[a.name] - PRIORITY[b.name],
    );
    const wanted = new Set(sorted.map((mark) => mark.key));
    let keep = 0;
    while (keep < open.length && open[keep]?.mark.key === sorted[keep]?.key) {
      keep += 1;
    }
    // Closing a mark only to open it again further in needs solid text on
    // both sides for emphasis; where that is missing, new marks go inside.
    const previous = pieces[index - 1];
    const regrouped = open.slice(keep).filter((entry) => wanted.has(entry.mark.key));
    if (
      regrouped.some((entry) => entry.mark.name !== 'link') &&
      !(solid(piece) && previous !== undefined && solid(previous))
    ) {
      while (keep < open.length && wanted.has(open[keep]?.mark.key ?? '')) {
        keep += 1;
      }
    }
    for (let at = open.length - 1; at >= keep; at -= 1) {
      const entry = open[at];
      if (entry) {
        close(entry, index - 1);
      }
    }
    open = open.slice(0, keep);

    for (const mark of sorted.filter((candidate) => !open.some((entry) => entry.mark.key === candidate.key))) {
      let char = '';
      if (mark.name === 'link') {
        emit({ text: '[', plain: false });
      } else {
        if (!solid(piece)) {
          misplaced.push({ index, key: mark.key });
        }
        flush();
        // Bold and italic take `_` after a `*`, so that two runs never merge into one.
        const star = lastChar(chunks.at(-1)) === '*' ? '_' : '*';
        char = { bold: star + star, italic: star, strike: '~~', highlight: '==' }[mark.name];
        emit({ text: char, plain: false, delimiter: { char: char.charAt(0), open: true } });
      }
      open.push({ mark, char });
    }

    switch (piece.kind) {
      case 'code':
        emit({ text: codeSpan(piece.text), plain: false });
        break;
      case 'break':
        if (options.singleLine) {
          text += ' ';
        } else {
          emit({ text: '\\\n', plain: false });
          lineStart = true;
        }
        break;
      case 'mention':
        emit({
          text: `[${escapeText(piece.text, false, true, options)}](${piece.target?.kind ?? ''}:${piece.target?.id ?? ''})`,
          plain: false,
        });
        break;
      default:
        text += piece.text;
    }
  });
  for (let at = open.length - 1; at >= 0; at -= 1) {
    const entry = open[at];
    if (entry) {
      close(entry, pieces.length - 1);
    }
  }
  flush();
  return { chunks, misplaced };
}

/** Inline content as Markdown. */
function writeInline(content: readonly JSONContent[], options: InlineOptions): string {
  const pieces = piecesOf(content);
  // A break at the very end of a block is not one Markdown keeps.
  while (pieces.at(-1)?.kind === 'break') {
    pieces.pop();
  }
  let settled = settleEdges(pieces);
  let { chunks, misplaced } = emitInline(settled, options);
  // Where marks overlap, one may have to close and open again next to a
  // space, which Markdown would not read: that space loses the mark, and
  // the rest is written again. A few rounds settle anything real; past
  // them, no whitespace keeps any emphasis, which always reads.
  for (let round = 0; misplaced.length > 0; round += 1) {
    settled =
      round < 4
        ? settleEdges(withoutMarks(settled, misplaced))
        : settled.map((piece) =>
            solid(piece) ? piece : { ...piece, marks: piece.marks.filter((mark) => !EMPHASIS.has(mark.name)) },
          );
    ({ chunks, misplaced } = emitInline(settled, options));
  }

  fixFlanking(chunks);
  // Nor are spaces that end a block.
  const last = chunks.at(-1);
  if (last?.plain) {
    let end = last.text.length;
    while (end > 0 && TRIMMED.test(last.text.charAt(end - 1))) {
      end -= 1;
    }
    last.text = last.text.slice(0, end) + Array.from(last.text.slice(end), encode).join('');
  }
  return chunks.map((chunk) => chunk.text).join('');
}

function textOf(node: JSONContent | undefined): string {
  if (!node) {
    return '';
  }
  if (node.type === 'text') {
    return node.text ?? '';
  }
  return (node.content ?? []).map(textOf).join('');
}

/** Each line of `text` behind `first` (the first line) or `rest`; blank lines stay blank. */
function prefixLines(text: string, first: string, rest: string): string {
  return text
    .split('\n')
    .map((line, index) => {
      if (index === 0) {
        return line ? first + line : first.trimEnd();
      }
      return line ? rest + line : '';
    })
    .join('\n');
}

const quote = (text: string) =>
  text
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');

const PARAGRAPH: InlineOptions = { block: true, singleLine: false };
/** How Markdown keeps an empty paragraph, as Tiptap writes one. */
const EMPTY_PARAGRAPH = '&nbsp;';
const LINE: InlineOptions = { block: false, singleLine: true };

function writeParagraph(node: JSONContent): string {
  // Markdown keeps no empty paragraph: `&nbsp;` is how one is written (a lone NBSP is written as `&#160;`).
  return writeInline(node.content ?? [], PARAGRAPH) || EMPTY_PARAGRAPH;
}

function writeHeading(node: JSONContent): string {
  const level = Math.min(Math.max(Number(node.attrs?.['level']) || 1, 1), 6);
  let markdown = writeInline(node.content ?? [], LINE);
  // A `#` at the end would close the heading.
  if (markdown.endsWith('#')) {
    markdown = `${markdown.slice(0, -1)}\\#`;
  }
  return markdown ? `${'#'.repeat(level)} ${markdown}` : '#'.repeat(level);
}

function writeCode(node: JSONContent): string {
  const code = textOf(node);
  let longest = 2;
  for (const run of code.match(/`+/g) ?? []) {
    longest = Math.max(longest, run.length);
  }
  const fence = '`'.repeat(longest + 1);
  const language = codeLanguage(node.attrs?.['language']) ?? '';
  return code ? `${fence}${language}\n${code}\n${fence}` : `${fence}${language}\n${fence}`;
}

function image(node: JSONContent): string | null {
  const src = safeMediaSrc(node.attrs?.['src']);
  if (!src) {
    return null;
  }
  const alt = typeof node.attrs?.['alt'] === 'string' ? node.attrs['alt'].replace(/\s+/g, ' ') : '';
  return `![${escapeText(alt, false, true, LINE)}${linkTail(src, shortString(node.attrs?.['title']))}`;
}

function link(text: string, href: string | null): string | null {
  return href ? `[${escapeText(text.replace(/\s+/g, ' '), false, true, LINE)}${linkTail(href, null)}` : null;
}

/** Each column's alignment: the first cell in it that has one. */
function columnAlignments(rows: readonly (readonly JSONContent[])[], columns: number): string[] {
  return Array.from({ length: columns }, (_, column) => {
    for (const row of rows) {
      const align = row[column]?.attrs?.['align'];
      if (align === 'left' || align === 'center' || align === 'right') {
        return align;
      }
    }
    return '';
  });
}

/** A cell's blocks on one line: GFM cells hold no more. */
function cellText(node: JSONContent): string {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return writeInline(node.content ?? [], LINE);
    case 'image':
      return image(node) ?? '';
    default:
      return (node.content ?? [])
        .map(cellText)
        .filter((text) => text)
        .join(' ');
  }
}

/**
 * A GFM table. Its first row is the header when it has header cells;
 * otherwise an empty header row goes first, which is how a table without
 * one is written. A cell spanning columns is followed by empty ones.
 */
function writeTable(node: JSONContent): string | null {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).flatMap((cell) => {
      const span = Math.min(Math.max(Number(cell.attrs?.['colspan']) || 1, 1), 1000);
      return [cell, ...Array.from({ length: span - 1 }, (): JSONContent => ({ type: 'tableCell' }))];
    }),
  );
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (columns === 0) {
    return null;
  }

  const line = (cells: readonly string[]) =>
    `| ${Array.from({ length: columns }, (_, column) => cells[column] ?? '').join(' | ')} |`;
  const texts = (row: readonly JSONContent[]) =>
    row.map((cell) => (cell.content ? cellText(cell) : '').replace(/\|/g, '\\|'));
  const separator = line(
    columnAlignments(rows, columns).map((align) =>
      align === 'left' ? ':--' : align === 'center' ? ':-:' : align === 'right' ? '--:' : '---',
    ),
  );

  const first = rows[0] ?? [];
  const header = first.some((cell) => cell.type === 'tableHeader') ? texts(first) : [];
  // A header row with nothing in it would read as no header at all, and so
  // lose a row: it stays in the body, as an empty first row.
  if (header.some((text) => text)) {
    rows.shift();
    return [line(header), separator, ...rows.map((row) => line(texts(row)))].join('\n');
  }
  return [line([]), separator, ...rows.map((row) => line(texts(row)))].join('\n');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function writeDetails(node: JSONContent): string {
  const [summary, content] = node.content ?? [];
  const title = escapeHtml(textOf(summary).replace(/\s+/g, ' ').trim());
  const body = writeBlocks(content?.content ?? []) || '&nbsp;';
  return `<details${node.attrs?.['open'] ? ' open' : ''}>\n<summary>${title}</summary>\n\n${body}\n\n</details>`;
}

interface ListStyle {
  /** `-` or `*`: sibling lists alternate, or Markdown would read them as one. */
  readonly bullet: string;
  /** `.` or `)`, alike. */
  readonly delimiter: string;
}

function writeList(node: JSONContent, style: ListStyle): string {
  const items = node.content ?? [];
  const ordered = node.type === 'orderedList';
  const written = Number(node.attrs?.['start'] ?? 1);
  // Markdown numbers lists from 0 up to nine digits.
  const start = Math.min(Math.max(Number.isFinite(written) ? Math.floor(written) : 1, 0), 1_000_000_000 - items.length);
  return items
    .map((item, index) => {
      let marker = `${style.bullet} `;
      if (ordered) {
        marker = `${start + index}${style.delimiter} `;
      } else if (node.type === 'taskList') {
        marker = `${style.bullet} [${item.attrs?.['checked'] ? 'x' : ' '}] `;
      }
      // A task item's text starts after `- `; its checkbox belongs to the text.
      const indent = node.type === 'taskList' ? 2 : marker.length;
      return prefixLines(writeBlocks(item.content ?? [], true), marker, ' '.repeat(indent));
    })
    .join('\n');
}

/** Whether `next` may follow a paragraph line directly, without merging into it. */
function interruptsParagraph(next: JSONContent): boolean {
  if (next.type === 'bulletList' || next.type === 'taskList') {
    return true;
  }
  // Only a list numbered from 1 may interrupt a paragraph.
  return next.type === 'orderedList' && (next.attrs?.['start'] ?? 1) === 1;
}

function writeBlock(node: JSONContent, style: ListStyle): string | null {
  switch (node.type) {
    case 'paragraph':
      return writeParagraph(node);
    case 'heading':
      return writeHeading(node);
    case 'codeBlock':
      return writeCode(node);
    case 'horizontalRule':
      return '---';
    case 'blockquote':
      return quote(writeBlocks(node.content ?? []) || '&nbsp;');
    case 'callout': {
      const content = node.content ?? [];
      const lead = content[0];
      // `---` straight after the alert line would underline it as a heading.
      const gap = lead && lead.type !== 'paragraph' && !interruptsParagraph(lead) ? '\n\n' : '\n';
      return quote(`[!${alertOf(node.attrs?.['variant'])}]${gap}${writeBlocks(content) || '&nbsp;'}`);
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return writeList(node, style);
    case 'table':
      return writeTable(node);
    case 'details':
      return writeDetails(node);
    case 'image':
      return image(node);
    case 'video':
      return link('video', safeMediaSrc(node.attrs?.['src']));
    case 'file':
      return link(shortString(node.attrs?.['name']) ?? 'file', safeMediaSrc(node.attrs?.['src']));
    case 'embed': {
      const href = safeHref(node.attrs?.['url']) ?? embedSrc(node.attrs?.['provider'], node.attrs?.['providerId']);
      return link(href ?? '', href);
    }
    default:
      return node.content ? writeBlocks(node.content) || null : null;
  }
}

/**
 * Blocks one after another, a blank line between. `tight`: a list item's,
 * where a nested list follows its paragraph on the next line.
 */
function writeBlocks(blocks: readonly JSONContent[], tight = false): string {
  return writtenBlocks(blocks, tight)
    .map(({ markdown, separator }, index) => (index > 0 ? separator + markdown : markdown))
    .join('');
}

/** Each block written, with what separates it from the one before. */
function writtenBlocks(blocks: readonly JSONContent[], tight: boolean): { markdown: string; separator: string }[] {
  const written: { markdown: string; separator: string }[] = [];
  let previous: JSONContent | null = null;
  let style: ListStyle = { bullet: '-', delimiter: '.' };
  for (const block of blocks) {
    const bullets = block.type === 'bulletList' || block.type === 'taskList';
    const afterBullets = previous?.type === 'bulletList' || previous?.type === 'taskList';
    style = {
      bullet: bullets && afterBullets && style.bullet === '-' ? '*' : '-',
      delimiter:
        block.type === 'orderedList' && previous?.type === 'orderedList' && style.delimiter === '.' ? ')' : '.',
    };
    const markdown = writeBlock(block, style);
    if (markdown === null) {
      continue;
    }
    const separator = tight && previous?.type === 'paragraph' && interruptsParagraph(block) ? '\n' : '\n\n';
    written.push({ markdown, separator });
    previous = block;
  }
  return written;
}

function withoutContents(node: JSONContent): JSONContent {
  return node.content
    ? {
        ...node,
        content: node.content.filter((child) => child.type !== 'tableOfContents').map(withoutContents),
      }
    : node;
}

/**
 * A document as Markdown: the same dialect markdownToDoc reads, so a
 * document written out and read back is the same document wherever
 * Markdown can say it. Takes whatever docToHtml takes (a document, an
 * envelope, a ProseMirror node), repaired to the schema first.
 *
 * Blocks only a newer schema has are written as their plain forms: tabs as
 * each title in bold and its content, steps as a numbered list, a carousel
 * as its images and lines. A table of contents is left out (its entries are
 * the headings). Text colour, underline, alignment and indent have no
 * Markdown and are dropped, their text kept. No trailing newline.
 *
 * Chips are links to `kind:id`, or with `chips: 'text'` what a reader sees
 * of them (MarkdownExportOptions).
 */
export function docToMarkdown(input: RenderableDoc, options: MarkdownExportOptions = {}): string {
  const valid = toValidDoc(docJson(input)).doc;
  const json = valid.copy(withLinkHrefs(valid.content)).toJSON() as JSONContent;
  const lowered = lowerDoc(withoutContents(json), 1);
  const blocks = (options.chips === 'text' ? withChipsAsText(lowered) : lowered).content ?? [];
  const written = writtenBlocks(blocks, false);
  // An editor keeps an empty paragraph at the end of a document; it is not content.
  while (written[0]?.markdown === EMPTY_PARAGRAPH) {
    written.shift();
  }
  while (written.at(-1)?.markdown === EMPTY_PARAGRAPH) {
    written.pop();
  }
  return written.map(({ markdown, separator }, index) => (index > 0 ? separator + markdown : markdown)).join('');
}
