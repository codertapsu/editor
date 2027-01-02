import type { JSONContent } from '@tiptap/core';
import { Lexer, Tokenizer, getDefaults } from 'marked';

import { textToDoc } from '../convert/html.js';
import { lowerDoc } from '../convert/lower.js';
import { toValidDoc } from '../convert/sanitize.js';
import type { DocMention } from '../render/mentions.js';
import { linkHref, safeMediaSrc } from '../safety.js';
import { requiredSchema } from '../schema/version.js';
import { decodeReferences } from './entities.js';
import {
  normalizeLabel,
  parseInline,
  plainText,
  type Inline,
  type LinkDefinition,
  type LinkDefinitions,
} from './inline.js';
import { codeLanguage, variantOf } from './syntax.js';

export interface MarkdownImportOptions {
  /**
   * The newest schema the result may need, for a client that reads only an
   * older one: what Markdown reads into is all schema 1 today, so this only
   * matters once it is not. A ceiling below 1 counts as 1.
   */
  ceiling?: number;
  /**
   * Which `[label](kind:id)` links read as chips (mention nodes): called
   * with each one's kind, id and label, it returns true to make it a chip.
   * Without it, none does. A chip's label is whatever the Markdown says, so
   * a host that notifies the people a document mentions would notify them
   * for pasted text; a link not read as a chip keeps its label as text, as
   * a refused link does. Markdown the app wrote itself (its own templates,
   * a document written out to be read back) can pass `() => true`; a
   * model's answer, only the chips that were in what it was sent.
   */
  chips?: (chip: DocMention) => boolean;
  /**
   * Whether a line end inside a paragraph is a line break (a hard break),
   * rather than the space CommonMark reads it as. For text whose lines were
   * laid out to be read as they are, as a chat message's or a pasted
   * email's: read with spaces, its lines would run together.
   */
  breaks?: boolean;
}

/** Whether a chip is read as one: only when the host says so. */
type ChipFilter = (chip: DocMention) => boolean;

/** The fields of marked's block tokens this reader looks at. */
interface Token {
  readonly type: string;
  readonly raw: string;
  readonly text?: string;
  readonly tokens?: readonly Token[];
  readonly depth?: number;
  readonly lang?: string | null;
  readonly ordered?: boolean;
  readonly start?: number | '';
  readonly items?: readonly Token[];
  readonly task?: boolean;
  readonly checked?: boolean;
  readonly header?: readonly { readonly text: string }[];
  readonly rows?: readonly (readonly { readonly text: string }[])[];
  readonly align?: readonly (string | null)[];
}

/**
 * How deeply quotes and lists, and collapsible sections, may nest. Each
 * level is read again for the next, so the work grows with the depth: no
 * document a person writes comes near this, and the schema keeps less.
 * Quotes and lists any deeper read as plain text; sections any deeper as
 * their lines of text.
 */
const MAX_DEPTH = 100;

/**
 * Markdown's blocks, lexed by marked through a lexer and a tokenizer of our
 * own, made with options of our own: nothing is registered on marked's
 * shared instance, so an app's own use of marked (an editor's Markdown
 * extension, say) and this reader never see each other's settings. HTML
 * blocks are switched off (HTML is text here), and inline lexing is left to
 * parseInline. A line that starts with a block's tag begins a paragraph of
 * its own all the same, as a section's `</details>` right under its text
 * does: marked would join it to the paragraph above, but leaves paragraphs
 * apart where their rule is not its own.
 */
function lexBlocks(markdown: string): { tokens: readonly Token[]; definitions: LinkDefinitions } {
  const options = { ...getDefaults(), gfm: true, pedantic: false };
  const tokenizer = new Tokenizer(options);
  tokenizer.html = () => undefined;
  tokenizer.paragraph = (source) => Tokenizer.prototype.paragraph.call(tokenizer, source);
  options.tokenizer = tokenizer;
  const lexer = new Lexer(options);
  lexer.inlineTokens = (_source, tokens = []) => tokens;
  const list = lexer.lex(markdown);

  const definitions = new Map<string, LinkDefinition>();
  for (const [label, { href, title }] of Object.entries(list.links)) {
    const key = normalizeLabel(label);
    if (!definitions.has(key)) {
      definitions.set(key, { href: decodeReferences(href ?? ''), title: title ? decodeReferences(title) : null });
    }
  }
  return { tokens: list as unknown as readonly Token[], definitions };
}

interface Marks {
  readonly marks: readonly NonNullable<JSONContent['marks']>[number][];
  /** Inside a link: a link written there reads as its text, and code loses its mark to keep the link. */
  readonly linked: boolean;
}

const NO_MARKS: Marks = { marks: [], linked: false };

function withMark(context: Marks, type: string, attrs?: Record<string, unknown>): Marks {
  return { ...context, marks: [...context.marks, attrs ? { type, attrs } : { type }] };
}

function textNode(text: string, marks: Marks['marks']): JSONContent {
  return marks.length > 0 ? { type: 'text', text, marks: [...marks] } : { type: 'text', text };
}

/**
 * Inline content as the schema holds it. Links pass through linkHref, as
 * pasted ones do, images through safeMediaSrc, and chips through the host's
 * `chips`; one that fails leaves its text. Images come out as image nodes,
 * for the caller to lift out of the text block. Code excludes every other
 * mark: inside a link, the link wins.
 */
function inlineContent(inlines: readonly Inline[], chips: ChipFilter, context: Marks = NO_MARKS): JSONContent[] {
  const content: JSONContent[] = [];
  for (const inline of inlines) {
    switch (inline.type) {
      case 'text':
        content.push(textNode(inline.text, context.marks));
        break;
      case 'code':
        content.push(textNode(inline.text, context.linked ? context.marks : [{ type: 'code' }]));
        break;
      case 'break':
        // A break takes the marks around it, as one typed in the editor does.
        content.push(
          context.marks.length > 0 ? { type: 'hardBreak', marks: [...context.marks] } : { type: 'hardBreak' },
        );
        break;
      case 'link': {
        const href = context.linked ? null : linkHref(inline.href);
        const inner = href
          ? { ...withMark(context, 'link', { href, title: inline.title }), linked: true }
          : { ...context, linked: true };
        content.push(...inlineContent(inline.children, chips, inner));
        break;
      }
      case 'mention': {
        const label = plainText(inline.children).replace(/\s+/g, ' ').trim();
        const { kind, id } = inline.target;
        if (!label) {
          break;
        }
        if (chips({ kind, id, label })) {
          const attrs = { id, label, kind };
          content.push(
            context.marks.length > 0
              ? { type: 'mention', attrs, marks: [...context.marks] }
              : { type: 'mention', attrs },
          );
        } else {
          // Its label, as a link that is refused keeps its text.
          content.push(...inlineContent(inline.children, chips, { ...context, linked: true }));
        }
        break;
      }
      case 'image': {
        const src = safeMediaSrc(inline.src);
        if (src) {
          content.push({ type: 'image', attrs: { src, alt: inline.alt || null, title: inline.title } });
        } else if (inline.alt) {
          content.push(textNode(inline.alt, context.marks));
        }
        break;
      }
      default:
        content.push(...inlineContent(inline.children, chips, withMark(context, inline.type)));
    }
  }
  return content.filter((node) => node.type !== 'text' || node.text);
}

function isBlank(node: JSONContent | undefined): boolean {
  return node?.type === 'hardBreak' || (node?.type === 'text' && !node.text?.trim());
}

function trimText(node: JSONContent, trim: (text: string) => string): JSONContent {
  return node.type === 'text' ? { ...node, text: trim(node.text ?? '') } : node;
}

/** Inline content without the blank text and breaks at the edges where an image was lifted out. */
function trimEdges(content: JSONContent[], start: boolean, end: boolean): JSONContent[] {
  let from = 0;
  let to = content.length;
  while (start && from < to && isBlank(content[from])) {
    from += 1;
  }
  while (end && to > from && isBlank(content[to - 1])) {
    to -= 1;
  }
  const trimmed = content.slice(from, to);
  const first = trimmed[0];
  const last = trimmed.at(-1);
  if (start && first) {
    trimmed[0] = trimText(first, (text) => text.trimStart());
  }
  if (end && last) {
    trimmed[trimmed.length - 1] = trimText(trimmed.at(-1) ?? last, (text) => text.trimEnd());
  }
  return trimmed;
}

/**
 * A text block's content with its images lifted out as blocks of their own,
 * where the schema keeps them: the text before an image, the image, the
 * text after it.
 */
function liftImages(content: JSONContent[], wrap: (content: JSONContent[]) => JSONContent): JSONContent[] {
  if (!content.some((node) => node.type === 'image')) {
    return [wrap(content)];
  }
  const blocks: JSONContent[] = [];
  let run: JSONContent[] = [];
  let afterImage = false;
  const flush = (beforeImage: boolean) => {
    const text = trimEdges(run, afterImage, beforeImage);
    if (text.length > 0) {
      blocks.push(wrap(text));
    }
    run = [];
  };
  for (const node of content) {
    if (node.type === 'image') {
      flush(true);
      blocks.push(node);
      afterImage = true;
    } else {
      run.push(node);
    }
  }
  flush(false);
  return blocks;
}

const paragraph = (content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };

const isBlankChar = (char: string | undefined) => char === ' ' || char === '\t' || char === '\n';

/**
 * `text` without the spaces, tabs and line ends at either end; an NBSP
 * stays. By hand: a pattern anchored at the end would try every space of a
 * long run inside the text, and take time with the square of its length.
 */
function trimLines(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isBlankChar(text[start])) {
    start += 1;
  }
  while (end > start && isBlankChar(text[end - 1])) {
    end -= 1;
  }
  return text.slice(start, end);
}

interface Reader {
  readonly definitions: LinkDefinitions;
  readonly chips: ChipFilter;
  /** Whether a line end inside a paragraph is a line break (MarkdownImportOptions.breaks). */
  readonly breaks: boolean;
  /** How many collapsible sections the blocks being read are in. */
  readonly depth: number;
}

function readParagraph(text: string, reader: Reader): JSONContent[] {
  const trimmed = trimLines(text);
  // How Markdown keeps an empty paragraph, as Tiptap writes one.
  if (trimmed === '&nbsp;' || trimmed === '\u00a0') {
    return [{ type: 'paragraph' }];
  }
  return liftImages(inlineContent(parseInline(text, reader.definitions, reader.breaks), reader.chips), paragraph);
}

function readHeading(token: Token, reader: Reader): JSONContent[] {
  // The schema has three levels: h4 to h6 read as h3.
  const level = Math.min(Math.max(token.depth ?? 1, 1), 3);
  const content = inlineContent(parseInline(token.text ?? '', reader.definitions, reader.breaks), reader.chips);
  const text = content.filter((node) => node.type !== 'image');
  const heading: JSONContent = { type: 'heading', attrs: { level } };
  if (text.length > 0) {
    heading.content = text;
  }
  return [heading, ...content.filter((node) => node.type === 'image')];
}

function readCode(token: Token): JSONContent {
  // The end of its last line, which marked keeps after indented lines, and after a blank line in a fence.
  const text = (token.text ?? '').replace(/\n$/, '');
  return {
    type: 'codeBlock',
    attrs: { language: codeLanguage(token.lang) },
    ...(text ? { content: [{ type: 'text', text }] } : {}),
  };
}

// GitHub's alert: the first line of a quote, alone.
const ALERT = /^\[!(note|tip|important|warning|caution)\][ \t]*(?:\n|$)/i;

function readQuote(token: Token, reader: Reader): JSONContent {
  const children = token.tokens ?? [];
  const first = children[0];
  const alert = first?.type === 'paragraph' ? ALERT.exec(first.text ?? '') : null;
  if (first && alert) {
    const rest = (first.text ?? '').slice(alert[0].length);
    const content = [...(trimLines(rest) ? readParagraph(rest, reader) : []), ...readBlocks(children.slice(1), reader)];
    return {
      type: 'callout',
      attrs: { variant: variantOf(alert[1] ?? '') },
      content: content.length > 0 ? content : [paragraph([])],
    };
  }
  const content = readBlocks(children, reader);
  return { type: 'blockquote', content: content.length > 0 ? content : [paragraph([])] };
}

/** A list item's blocks, without the task checkbox marked left in them. */
function readItem(item: Token, reader: Reader): JSONContent[] {
  let tokens = item.tokens ?? [];
  if (item.task) {
    tokens = tokens.filter((token) => token.type !== 'checkbox');
    const first = tokens[0];
    const checkbox = first?.tokens?.[0];
    // In a loose list marked puts the checkbox back in front of the first paragraph's text.
    if (first?.text !== undefined && checkbox?.type === 'checkbox' && first.text.startsWith(checkbox.raw)) {
      tokens = [{ ...first, text: first.text.slice(checkbox.raw.length) }, ...tokens.slice(1)];
    }
  }
  const content = readBlocks(tokens, reader);
  const lead = content[0];
  // An item starts with a paragraph: `- # Title` keeps its words as one.
  if (lead?.type === 'heading') {
    content[0] = paragraph(lead.content ?? []);
  }
  return content.length > 0 ? content : [paragraph([])];
}

/**
 * A list, or several: GitHub lets task items and plain items share a list,
 * the schema does not, so each run of either becomes a list of its own. An
 * ordered list keeps its start, and its numbering across the split.
 */
function readList(token: Token, reader: Reader): JSONContent[] {
  const items = token.items ?? [];
  const lists: JSONContent[] = [];
  let number = typeof token.start === 'number' ? token.start : 1;
  for (let index = 0; index < items.length;) {
    const task = Boolean(items[index]?.task);
    let end = index;
    while (end < items.length && Boolean(items[end]?.task) === task) {
      end += 1;
    }
    const run = items.slice(index, end);
    if (task) {
      lists.push({
        type: 'taskList',
        content: run.map((item) => ({
          type: 'taskItem',
          attrs: { checked: Boolean(item.checked) },
          content: readItem(item, reader),
        })),
      });
    } else {
      const content = run.map((item) => ({ type: 'listItem', content: readItem(item, reader) }));
      lists.push(
        token.ordered ? { type: 'orderedList', attrs: { start: number }, content } : { type: 'bulletList', content },
      );
    }
    number += run.length;
    index = end;
  }
  return lists;
}

const ALIGNMENTS = new Set(['left', 'center', 'right']);

/**
 * A GFM table: its first row as the header, each column's alignment on its
 * cells. A header row with nothing in it is how a table without one is
 * written, so it is left out.
 */
function readTable(token: Token, reader: Reader): JSONContent {
  const align = token.align ?? [];
  const row = (cells: readonly { readonly text: string }[], type: string): JSONContent => ({
    type: 'tableRow',
    content: cells.map((cell, index) => {
      const alignment = align[index];
      const content = liftImages(
        inlineContent(parseInline(cell.text, reader.definitions, reader.breaks), reader.chips),
        paragraph,
      );
      return {
        type,
        ...(alignment && ALIGNMENTS.has(alignment) ? { attrs: { align: alignment } } : {}),
        content,
      };
    }),
  });

  const header = token.header ?? [];
  const body = token.rows ?? [];
  const rows = body.map((cells) => row(cells, 'tableCell'));
  if (header.some((cell) => trimLines(cell.text)) || rows.length === 0) {
    rows.unshift(row(header, 'tableHeader'));
  }
  return { type: 'table', content: rows };
}

// One `[ \t]*` for each run of spaces: two side by side, around a title that
// is not there, would try every way of splitting a long run between them.
const DETAILS_OPEN = /^<details( open)?>[ \t]*(?:<summary>(.*)<\/summary>[ \t]*)?$/;
const SUMMARY = /^<summary>(.*)<\/summary>[ \t]*$/;
const DETAILS_CLOSE = /^<\/details>[ \t]*$/;

const isTextual = (token: Token | undefined): token is Token & { text: string } =>
  (token?.type === 'paragraph' || token?.type === 'text') && token.text !== undefined;

const linesOf = (token: Token & { text: string }) => trimLines(token.text).split('\n');

/** The first and the last line of a token's text, without splitting all of it. */
function edgeLines(token: Token & { text: string }): readonly [string, string] {
  const text = trimLines(token.text);
  const firstEnd = text.indexOf('\n');
  return [firstEnd < 0 ? text : text.slice(0, firstEnd), text.slice(text.lastIndexOf('\n') + 1)];
}

const startsDetails = (token: Token): boolean => isTextual(token) && DETAILS_OPEN.test(edgeLines(token)[0]);

/**
 * For each token, where a section whose content started there would end:
 * the token whose last line is the first `</details>` that no `<details>`
 * from there on has claimed, or -1. Found for all tokens at once, from the
 * running count of the sections open before each.
 */
function detailsEnds(tokens: readonly Token[]): number[] {
  const open = [0];
  for (const token of tokens) {
    let step = 0;
    if (isTextual(token)) {
      const [first, last] = edgeLines(token);
      const opens = DETAILS_OPEN.test(first);
      // A token that both opens and closes is a section of its own.
      if (opens !== DETAILS_CLOSE.test(last)) {
        step = opens ? 1 : -1;
      }
    }
    open.push((open.at(-1) ?? 0) + step);
  }
  // Content that starts at a token ends where the count first drops below its count there.
  const ends = new Array<number>(tokens.length + 1).fill(-1);
  const firstAt = new Map<number, number>();
  for (let index = tokens.length; index >= 0; index -= 1) {
    const count = open[index] ?? 0;
    ends[index] = (firstAt.get(count - 1) ?? 0) - 1;
    firstAt.set(count, index);
  }
  return ends;
}

/**
 * A collapsible section, written as GitHub writes one:
 *
 *     <details>
 *     <summary>Title</summary>
 *
 *     Content
 *
 *     </details>
 *
 * Only this shape is read, `<details open>` too; the title is text, its
 * character references read. Any other HTML stays text. Returns the section
 * and the index of the token that closes it, or null.
 */
function readDetails(
  tokens: readonly Token[],
  start: number,
  ends: readonly number[],
  reader: Reader,
): [JSONContent, number] | null {
  const first = tokens[start];
  if (!isTextual(first)) {
    return null;
  }
  const lines = linesOf(first);
  const open = DETAILS_OPEN.exec(lines[0] ?? '');
  if (!open) {
    return null;
  }

  let title = open[2];
  let rest = lines.slice(1);
  let index = start + 1;
  if (title === undefined) {
    if (rest.length === 0) {
      const next = tokens[index];
      if (!isTextual(next)) {
        return null;
      }
      rest = linesOf(next);
      index += 1;
    }
    const summary = SUMMARY.exec(rest[0] ?? '');
    if (!summary) {
      return null;
    }
    title = summary[1] ?? '';
    rest = rest.slice(1);
  }

  // The content runs to the `</details>` that closes this section, past nested ones.
  const end = ends[index] ?? -1;
  const closing = tokens[end];
  if (!isTextual(closing)) {
    return null;
  }
  const closingLines = linesOf(closing);
  const body: Token[] = [
    ...(rest.length > 0 ? [{ type: 'paragraph', raw: '', text: rest.join('\n') }] : []),
    ...tokens.slice(index, end),
    ...(closingLines.length > 1 ? [{ ...closing, text: closingLines.slice(0, -1).join('\n') }] : []),
  ];
  const content = readBlocks(body, { ...reader, depth: reader.depth + 1 });
  const summaryText = decodeReferences(title).replace(/\s+/g, ' ').trim();
  return [
    {
      type: 'details',
      attrs: { open: open[1] !== undefined },
      content: [
        summaryText
          ? { type: 'detailsSummary', content: [{ type: 'text', text: summaryText }] }
          : { type: 'detailsSummary' },
        { type: 'detailsContent', content: content.length > 0 ? content : [paragraph([])] },
      ],
    },
    end,
  ];
}

function readBlocks(tokens: readonly Token[], reader: Reader): JSONContent[] {
  const blocks: JSONContent[] = [];
  let ends: number[] | undefined;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    switch (token?.type) {
      case 'paragraph':
      case 'text': {
        const details =
          reader.depth < MAX_DEPTH && startsDetails(token)
            ? readDetails(tokens, index, (ends ??= detailsEnds(tokens)), reader)
            : null;
        if (details) {
          blocks.push(details[0]);
          index = details[1];
        } else {
          blocks.push(...readParagraph(token.text ?? '', reader));
        }
        break;
      }
      case 'heading':
        blocks.push(...readHeading(token, reader));
        break;
      case 'code':
        blocks.push(readCode(token));
        break;
      case 'hr':
        blocks.push({ type: 'horizontalRule' });
        break;
      case 'blockquote':
        blocks.push(readQuote(token, reader));
        break;
      case 'list':
        blocks.push(...readList(token, reader));
        break;
      case 'table':
        blocks.push(readTable(token, reader));
        break;
      default:
      // Blank lines and link definitions show nothing.
    }
  }
  return blocks;
}

const isSpaceOrEnd = (char: string | undefined) =>
  char === undefined || char === ' ' || char === '\t' || char === '\n' || char === '\r';

/** Where a list marker at `index` ends (`-`, `+`, `*`, or `1.` and `1)` up to nine digits), or -1. */
function listMarkerEnd(source: string, index: number): number {
  let end = index;
  const char = source[index];
  if (char === '-' || char === '+' || char === '*') {
    end += 1;
  } else {
    while (end < index + 9 && (source[end] ?? '') >= '0' && (source[end] ?? '') <= '9') {
      end += 1;
    }
    if (end === index || (source[end] !== '.' && source[end] !== ')')) {
      return -1;
    }
    end += 1;
  }
  return isSpaceOrEnd(source[end]) ? end : -1;
}

/**
 * How deeply the Markdown could nest its quotes and lists, as an upper
 * bound found in one pass. Only a line with a `>` or a list marker opens a
 * container, inside the ones it continues: each `>` or marker is one, and
 * every two columns of indent before the last of them at most one more (a
 * list item indents its content by two at least). The space a `>` may take
 * and what follows a list marker are not indent.
 */
function deepestNesting(source: string): number {
  let deepest = 0;
  for (let index = 0; index < source.length;) {
    let columns = 0;
    let indent = 0;
    let padding = 0;
    let afterList = false;
    let markers = 0;
    for (;;) {
      const char = source[index];
      if (char === ' ' || char === '\t') {
        const width = char === '\t' ? 4 - (columns % 4) : 1;
        columns += width;
        indent += afterList ? 0 : Math.max(0, width - padding);
        padding = 0;
        index += 1;
        continue;
      }
      const end = char === '>' ? index + 1 : listMarkerEnd(source, index);
      if (end < 0) {
        break;
      }
      markers += 1;
      deepest = Math.max(deepest, markers + Math.floor(indent / 2));
      padding = char === '>' ? 1 : 0;
      afterList ||= char !== '>';
      columns += end - index;
      index = end;
    }
    const next = source.indexOf('\n', index);
    index = next < 0 ? source.length : next + 1;
  }
  return deepest;
}

/** The blocks of a document, or, where Markdown is too deep to read, its lines as paragraphs. */
function readDocument(source: string, chips: ChipFilter, breaks: boolean): JSONContent {
  if (deepestNesting(source) > MAX_DEPTH) {
    return textToDoc(source);
  }
  try {
    const { tokens, definitions } = lexBlocks(source);
    const content = readBlocks(tokens, { definitions, chips, breaks, depth: 0 });
    return { type: 'doc', content: content.length > 0 ? content : [paragraph([])] };
  } catch {
    // marked and this reader recurse once per level of nesting, and a stack
    // only goes so deep: such a document keeps its words.
    return textToDoc(source);
  }
}

/**
 * The host's `chips` as a filter that says yes only with a plain `true`: a
 * predicate that throws, or answers anything else (a promise, say), refuses
 * the chip, so a mistake there never lets one in.
 */
function chipFilter(chips: MarkdownImportOptions['chips']): ChipFilter {
  if (typeof chips !== 'function') {
    return () => false;
  }
  return (chip) => {
    try {
      return chips(chip) === true;
    } catch {
      return false;
    }
  };
}

/**
 * Markdown as a document: CommonMark and GitHub's flavour (tables, task
 * lists, strikethrough, bare links, alerts), plus `==highlight==` and, where
 * `options.chips` lets them in, `[Name](kind:id)` chips. Runs on a server:
 * no DOM.
 *
 * Markdown from anywhere is untrusted, as pasted HTML is: links pass through
 * linkHref and images through safeMediaSrc, and HTML is text, never markup,
 * except the `<details>` shape a collapsible section is written in. The
 * result is schema-valid. Never throws: quotes and lists nested more than
 * 100 deep come back as the text, a paragraph per line.
 */
export function markdownToDoc(markdown: string, options: MarkdownImportOptions = {}): JSONContent {
  // CommonMark replaces NUL; a byte order mark is not content.
  const source = (typeof markdown === 'string' ? markdown : '').replace(/^\ufeff/, '').replace(/\0/g, '\ufffd');
  const doc = toValidDoc(
    readDocument(source, chipFilter(options.chips), options.breaks === true),
  ).doc.toJSON() as JSONContent;
  const ceiling = options.ceiling;
  if (typeof ceiling !== 'number' || Number.isNaN(ceiling)) {
    return doc;
  }
  const allowed = Math.max(1, Math.floor(ceiling));
  return requiredSchema(doc) > allowed ? lowerDoc(doc, allowed) : doc;
}
