import type { JSONContent } from '@tiptap/core';

import { linkHref, positiveInt, safeColor, safeHref, safeMediaSrc, shortString } from '../safety.js';
import { clampIndent } from '../schema/attributes.js';
import { carouselAspect, tocDepth } from '../schema/blocks.js';
import { dividerColor, dividerVariant } from '../schema/divider-style.js';
import { paletteToken } from '../schema/palette.js';
import { cellVerticalAlign } from '../schema/table-presentation.js';
import { getEditorSchema } from '../schema/extensions.js';
import { isEmbedId, parseEmbedUrl, type EmbedProvider } from '../schema/embeds.js';
import { IMAGE_FITS, calloutVariant, imageRadius, mediaAlign } from '../schema/nodes.js';

/**
 * Yoopta content (blocks keyed by id, each a Slate tree) → a ProseMirror
 * document in the editor-core schema.
 *
 * Input is untrusted and may come from three writers: the Yoopta editor, the
 * server's Y.Doc write-through (which until 2026-11 spread element props onto
 * the element instead of nesting them), and server-side producers (AI
 * assistant, bots). Nothing here throws: what cannot be mapped exactly is kept
 * in a simpler form or dropped, and every such decision is counted in the
 * report so a migration can be audited.
 */

type Json = Record<string, unknown>;
type MarkJson = NonNullable<JSONContent['marks']>[number];

export interface ConversionReport {
  /** Constructs kept in a simpler form, by kind — e.g. `block:Steps`. */
  degraded: Record<string, number>;
  /** Constructs that could not be kept at all, by kind. */
  dropped: Record<string, number>;
}

export interface YooptaConversion {
  doc: JSONContent;
  report: ConversionReport;
}

interface Context {
  report: ConversionReport;
}

type ListKind = 'bulletList' | 'orderedList' | 'taskList';

const LIST_KINDS: Record<string, ListKind> = {
  BulletedList: 'bulletList',
  NumberedList: 'orderedList',
  TodoList: 'taskList',
};

/** The element type of a list block's own items. */
const LIST_ELEMENTS: Record<string, string> = {
  BulletedList: 'bulleted-list',
  NumberedList: 'numbered-list',
  TodoList: 'todo-list',
};

const HEADING_LEVELS: Record<string, number> = { HeadingOne: 1, HeadingTwo: 2, HeadingThree: 3 };

const MEDIA_ELEMENTS = new Set(['image', 'video', 'file', 'embed']);

// `left` is the default and is not stored.
const ALIGNMENTS = new Set(['center', 'right', 'justify']);

const CODE_LANGUAGE = /^[a-z0-9][a-z0-9+#._-]{0,39}$/i;

const LINK_ATTRS = { target: '_blank', rel: 'noopener noreferrer nofollow' };

// --- small helpers -------------------------------------------------------------

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isTextLeaf(value: unknown): value is Json & { text: string } {
  return isRecord(value) && typeof value['text'] === 'string';
}

function isElementOf(type: string) {
  return (value: unknown): value is Json => isRecord(value) && value['type'] === type;
}

/**
 * An element's props. Fallback for rows written by the old server
 * write-through, which spread props onto the element itself.
 */
function propsOf(element: Json | undefined): Json {
  if (!element) {
    return {};
  }
  return isRecord(element['props']) ? element['props'] : element;
}

function count(bucket: Record<string, number>, key: string): void {
  bucket[key] = (bucket[key] ?? 0) + 1;
}

/** Drop null/undefined values so attributes fall back to their defaults. */
function clean(values: Json): Json {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null && value !== undefined));
}

function node(type: string, attrs?: Json | null, content?: JSONContent[]): JSONContent {
  const result: JSONContent = { type };
  if (attrs) {
    const kept = clean(attrs);
    if (Object.keys(kept).length > 0) {
      result.attrs = kept;
    }
  }
  if (content && content.length > 0) {
    result.content = content;
  }
  return result;
}

function alignOf(value: unknown): string | null {
  return typeof value === 'string' && ALIGNMENTS.has(value) ? value : null;
}

function findAll(root: unknown, type: string, found: Json[] = []): Json[] {
  if (!isRecord(root)) {
    return found;
  }
  if (root['type'] === type) {
    found.push(root);
  }
  for (const child of asArray(root['children'])) {
    findAll(child, type, found);
  }
  return found;
}

function findFirst(root: unknown, type: string): Json | undefined {
  return findAll(root, type)[0];
}

/** All text under an element, mentions as `@name` — for code and titles. */
function collectText(children: unknown): string {
  let text = '';
  for (const child of asArray(children)) {
    if (isTextLeaf(child)) {
      text += child.text;
    } else if (isRecord(child)) {
      if (isMention(child)) {
        const name = shortString(propsOf(child)['name']);
        if (name) {
          text += `@${name}`;
        }
      } else {
        text += collectText(child['children']);
      }
    }
  }
  return text;
}

// --- inline content -----------------------------------------------------------

interface InlineOptions {
  /** For text-only containers (details summary): mentions as text, no hard breaks. */
  plain?: boolean;
}

function marksOf(leaf: Json, ctx: Context): MarkJson[] {
  // Tiptap's code mark excludes every other mark.
  if (leaf['code'] === true) {
    return [{ type: 'code' }];
  }

  const marks: MarkJson[] = [];
  if (leaf['bold'] === true) {
    marks.push({ type: 'bold' });
  }
  if (leaf['italic'] === true) {
    marks.push({ type: 'italic' });
  }
  if (leaf['underline'] === true) {
    marks.push({ type: 'underline' });
  }
  if (leaf['strike'] === true) {
    marks.push({ type: 'strike' });
  }

  const highlight = leaf['highlight'];
  if (isRecord(highlight)) {
    const background = safeColor(highlight['backgroundColor']);
    const color = safeColor(highlight['color']);
    if (background) {
      marks.push({ type: 'highlight', attrs: { color: background } });
    }
    if (color) {
      marks.push({ type: 'textStyle', attrs: { color } });
    }
    if (highlight['backgroundImage']) {
      count(ctx.report.degraded, 'mark:highlight-gradient');
    }
  }

  return marks;
}

function combineMarks(inherited: MarkJson[], own: MarkJson[]): MarkJson[] {
  if (own.some((mark) => mark.type === 'code')) {
    return [{ type: 'code' }];
  }
  return [...inherited, ...own];
}

/**
 * Marks in the schema's order, the order ProseMirror keeps them in: the JSON
 * is then canonical, so the same content always serializes, and seeds, the same.
 * (`schema.marks` lists the mark types in rank order.)
 */
function canonicalMarks(marks: MarkJson[]): MarkJson[] {
  const order = Object.keys(getEditorSchema().marks);
  const rank = (type: string) => {
    const index = order.indexOf(type);
    return index === -1 ? order.length : index;
  };
  return [...marks].sort((a, b) => rank(a.type) - rank(b.type));
}

function pushText(out: JSONContent[], raw: string, unordered: MarkJson[], options: InlineOptions): void {
  const text = raw.replace(/\r/g, '');
  if (text.length === 0) {
    return;
  }
  const marks = canonicalMarks(unordered);

  // A Slate soft break is a "\n" inside the text; ProseMirror needs a node.
  const parts = options.plain ? [text.replace(/\n/g, ' ')] : text.split('\n');
  parts.forEach((part, index) => {
    if (index > 0) {
      out.push({ type: 'hardBreak' });
    }
    if (part.length > 0) {
      out.push(marks.length > 0 ? { type: 'text', text: part, marks } : { type: 'text', text: part });
    }
  });
}

function isMention(element: Json): boolean {
  if (element['type'] === 'mention') {
    return true;
  }
  // Flattened by the old write-through: `type` became the mention kind.
  return element['nodeType'] === 'inlineVoid' && typeof element['name'] === 'string';
}

function convertMention(element: Json, ctx: Context): JSONContent | null {
  const props = propsOf(element);
  const id = shortString(props['id'], 128);
  const name = shortString(props['name']);

  if (!id) {
    count(ctx.report.dropped, 'inline:mention-without-id');
    return name ? { type: 'text', text: `@${name}` } : null;
  }

  const rawKind = shortString(props['type'], 32);
  const kind = rawKind && rawKind !== 'mention' ? rawKind : 'user';

  return node('mention', { id, label: name ?? id, kind });
}

function convertInlines(
  children: unknown,
  ctx: Context,
  options: InlineOptions = {},
  inherited: MarkJson[] = [],
): JSONContent[] {
  const out: JSONContent[] = [];

  for (const child of asArray(children)) {
    if (isTextLeaf(child)) {
      pushText(out, child.text, combineMarks(inherited, marksOf(child, ctx)), options);
      continue;
    }
    if (!isRecord(child)) {
      continue;
    }

    if (isMention(child)) {
      const mention = convertMention(child, ctx);
      if (!mention) {
        continue;
      }
      if (options.plain && mention.type === 'mention') {
        pushText(out, `@${String(mention.attrs?.['label'] ?? '')}`, inherited, options);
      } else {
        out.push(mention);
      }
      continue;
    }

    if (child['type'] === 'link') {
      const props = propsOf(child);
      // As autolink stores a link: "example.com" as https, an email address as mailto.
      const href = linkHref(props['url']);
      if (!href) {
        count(ctx.report.dropped, 'mark:link-unsafe-url');
      }
      const title = shortString(props['title']);
      const link: MarkJson[] = href
        ? [{ type: 'link', attrs: { href, ...LINK_ATTRS, ...(title ? { title } : {}) } }]
        : [];
      out.push(...convertInlines(child['children'], ctx, options, [...inherited, ...link]));
      continue;
    }

    if (MEDIA_ELEMENTS.has(String(child['type']))) {
      count(ctx.report.dropped, 'inline:media');
      continue;
    }

    // Emoji and other inline wrappers keep their text.
    out.push(...convertInlines(child['children'], ctx, options, inherited));
  }

  return out;
}

function textBlock(type: 'paragraph' | 'heading', element: Json | undefined, attrs: Json, ctx: Context): JSONContent {
  return node(type, attrs, element ? convertInlines(element['children'], ctx) : []);
}

// --- blocks -------------------------------------------------------------------

function codeBlock(element: Json | undefined, languageValue: unknown = propsOf(element)['language']): JSONContent {
  const language = shortString(languageValue, 40);
  const text = element ? collectText(element['children']).replace(/\r/g, '') : '';

  return node(
    'codeBlock',
    { language: language && CODE_LANGUAGE.test(language) ? language.toLowerCase() : null },
    text.length > 0 ? [{ type: 'text', text }] : [],
  );
}

/**
 * The player a Yoopta provider record points at: its own type and id when
 * well formed, else what its link points at. Yoopta kept the whole link as
 * the id for Figma and SoundCloud, so that is read as a link too.
 */
function playerOf(provider: Json | null): { provider: EmbedProvider; id: string } | null {
  if (!provider) {
    return null;
  }
  const { type, id } = provider;
  if (isEmbedId(type, id)) {
    return { provider: type as EmbedProvider, id: id as string };
  }
  return parseEmbedUrl(provider['url']) ?? parseEmbedUrl(id);
}

/**
 * A media element. Its alignment is the element's own `alignment` (what
 * Yoopta's toolbar wrote), else its block's `meta.align` (what its HTML
 * export read); left, the default, is not stored.
 */
function mediaNode(element: Json, ctx: Context, blockAlign?: unknown): JSONContent[] {
  const props = propsOf(element);
  const align = mediaAlign(props['alignment'] ?? blockAlign);
  const sizes = isRecord(props['sizes']) ? props['sizes'] : {};
  const width = positiveInt(sizes['width']);
  const height = positiveInt(sizes['height']);
  if (typeof sizes['width'] === 'string' && sizes['width'].trim().endsWith('%')) {
    count(ctx.report.degraded, 'media:percent-size');
  }

  const provider = isRecord(props['provider']) ? props['provider'] : null;
  const player = playerOf(provider);

  switch (element['type']) {
    case 'image': {
      const src = safeMediaSrc(props['src']);
      if (!src) {
        count(ctx.report.dropped, 'media:image-without-usable-src');
        return [];
      }
      const fit = (IMAGE_FITS as readonly unknown[]).includes(props['fit']) ? props['fit'] : null;
      return [
        node('image', {
          src,
          alt: shortString(props['alt']),
          width,
          height,
          fit,
          align,
          radius: imageRadius(props['borderRadius']),
        }),
      ];
    }

    case 'video': {
      if (player) {
        return [
          node('embed', {
            provider: player.provider,
            providerId: player.id,
            url: safeHref(provider?.['url']),
            width,
            height,
            align,
          }),
        ];
      }
      const src = safeMediaSrc(props['src']);
      if (!src) {
        // A provider no player here knows, with a link: kept as that link.
        const url = safeHref(provider?.['url']);
        if (url) {
          count(ctx.report.degraded, 'media:video-not-allowlisted');
          return [node('embed', { provider: shortString(provider?.['type'], 32), url })];
        }
        count(ctx.report.dropped, 'media:video-without-usable-src');
        return [];
      }
      // Only what differs from how a video played before: controls hidden,
      // loop, muted, autoplay.
      const settings = isRecord(props['settings']) ? props['settings'] : {};
      return [
        node('video', {
          src,
          poster: safeMediaSrc(props['poster']),
          width,
          height,
          align,
          fit: (IMAGE_FITS as readonly unknown[]).includes(props['fit']) ? props['fit'] : null,
          controls: settings['controls'] === false ? false : null,
          loop: settings['loop'] === true ? true : null,
          muted: settings['muted'] === true ? true : null,
          autoplay: settings['autoPlay'] === true ? true : null,
        }),
      ];
    }

    case 'file': {
      const src = safeMediaSrc(props['src']);
      if (!src) {
        count(ctx.report.dropped, 'media:file-without-usable-src');
        return [];
      }
      return [
        node('file', {
          src,
          name: shortString(props['name']),
          size: positiveInt(props['size']),
          format: shortString(props['format'], 32),
        }),
      ];
    }

    case 'embed': {
      const url = safeHref(provider?.['url']);
      if (player) {
        return [
          node('embed', {
            provider: player.provider,
            providerId: player.id,
            url,
            width,
            height,
            align,
          }),
        ];
      }
      if (url) {
        count(ctx.report.degraded, 'media:embed-not-allowlisted');
        return [node('embed', { provider: shortString(provider?.['type'], 32), url })];
      }
      count(ctx.report.dropped, 'media:embed-without-provider');
      return [];
    }

    default:
      return [];
  }
}

/** Text-bearing elements become paragraphs, media stays media, in reading order. */
function flatten(elements: unknown[], ctx: Context): JSONContent[] {
  const out: JSONContent[] = [];

  for (const element of elements) {
    if (!isRecord(element)) {
      continue;
    }

    if (MEDIA_ELEMENTS.has(String(element['type']))) {
      out.push(...mediaNode(element, ctx));
      continue;
    }

    const children = asArray(element['children']);
    if (children.some(isTextLeaf)) {
      const inlines = convertInlines(children, ctx);
      if (inlines.length > 0) {
        out.push(node('paragraph', null, inlines));
      }
      continue;
    }

    out.push(...flatten(children, ctx));
  }

  return out;
}

function spanOf(value: unknown): number | null {
  const span = positiveInt(value);
  return span && span > 1 ? span : null;
}

function table(root: Json | undefined, ctx: Context): JSONContent[] {
  const props = propsOf(root);
  const headerRow = props['headerRow'] === true;
  const headerColumn = props['headerColumn'] === true;
  const widths = asArray(props['columnWidths']);

  const rows = asArray(root?.['children'])
    .filter(isElementOf('table-row'))
    .map((row, rowIndex) => {
      // Yoopta's widths are per column: a cell spanning columns takes each one's.
      let column = 0;
      const cells = asArray(row['children'])
        .filter(isElementOf('table-data-cell'))
        .map((cell, cellIndex) => {
          const cellProps = propsOf(cell);
          const header =
            cellProps['asHeader'] === true || (headerRow && rowIndex === 0) || (headerColumn && cellIndex === 0);
          const colspan = spanOf(cellProps['colSpan']);
          const spanned = Array.from(
            { length: colspan ?? 1 },
            (_, offset) => positiveInt(widths[column + offset]) ?? 0,
          );
          column += colspan ?? 1;
          const align = alignOf(cellProps['align']);

          return node(
            header ? 'tableHeader' : 'tableCell',
            {
              colspan,
              rowspan: spanOf(cellProps['rowSpan']),
              colwidth: rowIndex === 0 && spanned.some(Boolean) ? spanned : null,
              // The cell's own alignment (Tiptap's), not its paragraph's.
              align: align === 'justify' ? null : align,
              background: paletteToken(cellProps['backgroundColor']),
              color: paletteToken(cellProps['color']),
              verticalAlign: cellVerticalAlign(cellProps['verticalAlign']),
            },
            [textBlock('paragraph', cell, {}, ctx)],
          );
        });

      return node('tableRow', null, cells);
    })
    .filter((row) => (row.content?.length ?? 0) > 0);

  if (rows.length === 0) {
    count(ctx.report.dropped, 'block:Table-empty');
    return [];
  }

  return [
    node(
      'table',
      {
        borderless: props['bordered'] === false ? true : null,
        compact: props['compact'] === true ? true : null,
      },
      rows,
    ),
  ];
}

function accordion(root: Json | undefined, ctx: Context): JSONContent[] {
  const items = findAll(root, 'accordion-list-item');
  if (items.length === 0) {
    count(ctx.report.dropped, 'block:Accordion-empty');
    return [];
  }

  return items.map((item) => {
    const heading = findFirst(item, 'accordion-list-item-heading');
    const content = findFirst(item, 'accordion-list-item-content');
    const body = content ? flatten([content], ctx) : [];

    return node('details', { open: propsOf(item)['isExpanded'] === true }, [
      node('detailsSummary', null, heading ? convertInlines(heading['children'], ctx, { plain: true }) : []),
      node('detailsContent', null, body.length > 0 ? body : [node('paragraph')]),
    ]);
  });
}

/** Yoopta's Steps: a step per item, in place order (Yoopta numbered by position), title over body. */
function steps(root: Json | undefined, ctx: Context): JSONContent[] {
  const items = findAll(root, 'step-list-item');
  if (items.length === 0) {
    const flat = flatten(root ? [root] : [], ctx);
    count(flat.length > 0 ? ctx.report.degraded : ctx.report.dropped, 'block:Steps');
    return flat;
  }

  return [
    node(
      'steps',
      null,
      items.map((item) => {
        const heading = findFirst(item, 'step-list-item-heading');
        const content = findFirst(item, 'step-list-item-content');
        const body = content ? flatten([content], ctx) : [];
        return node('step', null, [
          node('stepTitle', null, heading ? convertInlines(heading['children'], ctx) : []),
          ...(body.length > 0 ? body : [node('paragraph')]),
        ]);
      }),
    ),
  ];
}

/** A tab title: plain text on one line, or nothing. */
function titleText(element: Json | undefined): JSONContent[] {
  const title = element ? collectText(element['children']).replace(/\s+/g, ' ').trim() : '';
  return title ? [{ type: 'text', text: title }] : [];
}

/** The heading a Yoopta tab panel belongs to: by its referenceId, else by position. */
function headingFor(headings: Json[], content: Json, index: number): Json | undefined {
  const reference = propsOf(content)['referenceId'];
  return headings.find((heading) => heading['id'] === reference) ?? headings[index];
}

/**
 * Yoopta's CodeGroup: tabs whose panels are each one code block. A panel's
 * language is its own (Yoopta's picker sets it there), else that of the code
 * element inside it (tabs added in Yoopta's editor nest one).
 */
function codeGroup(root: Json | undefined, ctx: Context): JSONContent[] {
  const headings = findAll(root, 'code-group-item-heading');
  const contents = findAll(root, 'code-group-content');
  if (contents.length === 0) {
    count(ctx.report.dropped, 'block:CodeGroup');
    return [];
  }

  return [
    node(
      'tabs',
      null,
      contents.map((content, index) => {
        const nested = findAll(content, 'code').find((element) => element !== content);
        const language = propsOf(content)['language'] ?? propsOf(nested)['language'];
        return node('tab', null, [
          node('tabTitle', null, titleText(headingFor(headings, content, index))),
          codeBlock(content, language),
        ]);
      }),
    ),
  ];
}

/**
 * Yoopta's Tabs: a tab per heading, its panel the one whose referenceId is
 * the heading's, else the first panel no heading has claimed. No panel goes
 * to two tabs, and none is lost: a panel left over is a tab of its own,
 * untitled (reported as degraded).
 */
function tabs(root: Json | undefined, ctx: Context): JSONContent[] {
  const headings = findAll(root, 'tabs-item-heading');
  const contents = findAll(root, 'tabs-item-content');
  if (headings.length === 0) {
    const flat = flatten(root ? [root] : [], ctx);
    count(flat.length > 0 ? ctx.report.degraded : ctx.report.dropped, 'block:Tabs');
    return flat;
  }

  const claimed = new Set<Json>();
  const claim = (panel: Json | undefined) => {
    if (panel) {
      claimed.add(panel);
    }
    return panel;
  };
  // Unclaimed only: two headings sharing an id get a panel each.
  const referenced = headings.map((heading) =>
    claim(contents.find((content) => !claimed.has(content) && propsOf(content)['referenceId'] === heading['id'])),
  );
  const panels = referenced.map((panel) => panel ?? claim(contents.find((content) => !claimed.has(content))));
  const leftovers = contents.filter((content) => !claimed.has(content));
  if (leftovers.length > 0) {
    count(ctx.report.degraded, 'block:Tabs-panel-without-heading');
  }

  const tab = (title: JSONContent[], panel: Json | undefined) => {
    const body = panel ? flatten([panel], ctx) : [];
    return node('tab', null, [node('tabTitle', null, title), ...(body.length > 0 ? body : [node('paragraph')])]);
  };
  return [
    node('tabs', null, [
      ...headings.map((heading, index) => tab(titleText(heading), panels[index])),
      ...leftovers.map((panel) => tab([], panel)),
    ]),
  ];
}

/** Elements in Yoopta's `order` prop when every one has it; otherwise as stored. */
function inOrder(items: Json[]): Json[] {
  const orders = items.map((item) => propsOf(item)['order']);
  if (!orders.every((order) => typeof order === 'number' && Number.isFinite(order))) {
    return items;
  }

  return items
    .map((item, index) => ({ item, index, order: orders[index] as number }))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ item }) => item);
}

/**
 * Yoopta's Carousel: a slide per image and per line of text, in the slides'
 * order (a slide holds one or the other). Other media a slide held,
 * which a carousel cannot, follows it.
 */
function carousel(root: Json | undefined, ctx: Context): JSONContent[] {
  const slides: JSONContent[] = [];
  const after: JSONContent[] = [];
  for (const item of inOrder(findAll(root, 'carousel-list-item'))) {
    for (const piece of flatten([item], ctx)) {
      (piece.type === 'image' || piece.type === 'paragraph' ? slides : after).push(piece);
    }
  }
  if (after.length > 0) {
    count(ctx.report.degraded, 'carousel:media-after');
  }
  if (slides.length === 0) {
    count(ctx.report.dropped, 'block:Carousel-empty');
    return after;
  }
  // `aspect` is not Yoopta's: docToYoopta keeps it there so a round trip keeps it.
  const aspect = propsOf(root)['aspect'];
  return [node('carousel', { aspect: aspect === undefined ? null : carouselAspect(aspect) }, slides), ...after];
}

function convertBlock(block: Json, ctx: Context): JSONContent[] {
  const type = String(block['type']);
  const elements = asArray(block['value']).filter(isRecord);
  const first = elements[0];
  const meta = isRecord(block['meta']) ? block['meta'] : {};
  const textAlign = alignOf(meta['align']);
  const indent = clampIndent(meta['depth']) || null;

  // Extra root elements are text the user typed after an Enter that Yoopta
  // mishandled on Android; the old exporters dropped them, keep them here.
  const rest = elements.slice(1).map((element) => textBlock('paragraph', element, { textAlign, indent }, ctx));

  if (type === 'Paragraph') {
    return [textBlock('paragraph', first, { textAlign, indent }, ctx), ...rest];
  }

  const level = HEADING_LEVELS[type];
  if (level) {
    return [textBlock('heading', first, { level, textAlign, indent }, ctx), ...rest];
  }

  switch (type) {
    case 'Blockquote':
      return [node('blockquote', null, [textBlock('paragraph', first, { textAlign }, ctx), ...rest])];
    case 'Callout':
      return [
        node('callout', { variant: calloutVariant(propsOf(first)['theme']) }, [
          textBlock('paragraph', first, { textAlign }, ctx),
          ...rest,
        ]),
      ];
    case 'Code':
      return (elements.length > 0 ? elements : [undefined]).map((element) => codeBlock(element));
    case 'CodeGroup':
      return codeGroup(first, ctx);
    case 'Divider': {
      // Yoopta's defaults (solid, #EFEFEE) are a plain divider: schema 1.
      const props = propsOf(first);
      return [
        node('horizontalRule', {
          variant: dividerVariant(props['theme']),
          color: dividerColor(props['color']),
        }),
      ];
    }
    case 'Image':
    case 'Video':
    case 'File':
    case 'Embed':
      return first ? mediaNode(first, ctx, meta['align']) : [];
    case 'Table':
      return table(first, ctx);
    case 'Accordion':
      return accordion(first, ctx);
    case 'Steps':
      return steps(first, ctx);
    case 'Carousel':
      return carousel(first, ctx);
    case 'Tabs':
      return tabs(first, ctx);
    case 'TableOfContents': {
      const props = propsOf(first);
      const title = shortString(props['title'], 120);
      return [
        node('tableOfContents', {
          depth: props['depth'] === undefined ? null : tocDepth(props['depth']),
          // Yoopta's English default: a reader shows its own.
          title: title === 'Table of Contents' ? null : title,
          numbered: props['showNumbers'] === true ? true : null,
          collapsible: props['collapsible'] === true ? true : null,
        }),
      ];
    }
    default: {
      // Anything unknown: text and media, in reading order.
      const blocks = flatten(elements, ctx);
      count(blocks.length > 0 ? ctx.report.degraded : ctx.report.dropped, `block:${type}`);
      return blocks;
    }
  }
}

// --- lists --------------------------------------------------------------------

interface ListEntry {
  kind: ListKind;
  depth: number;
  item: JSONContent;
}

/**
 * A list block's items. It normally holds one, but an Enter that Yoopta
 * mishandled on Android left extra root elements behind, and Yoopta drew each
 * one of the block's own type as an item of its own — in a to-do list, each
 * with its own checkbox. Those stay items, at the block's depth and with their
 * own state; a root of any other type joins the item before it as a paragraph.
 */
function listEntries(block: Json, ctx: Context): ListEntry[] {
  const type = String(block['type']);
  const kind = LIST_KINDS[type] ?? 'bulletList';
  const ownElement = LIST_ELEMENTS[type];
  const meta = isRecord(block['meta']) ? block['meta'] : {};
  const textAlign = alignOf(meta['align']);
  const depth = clampIndent(meta['depth']);
  const entries: ListEntry[] = [];

  const startItem = (element: Json | undefined) => {
    const content = [textBlock('paragraph', element, { textAlign }, ctx)];
    entries.push({
      kind,
      depth,
      item:
        kind === 'taskList'
          ? node('taskItem', { checked: propsOf(element)['checked'] === true }, content)
          : node('listItem', null, content),
    });
  };

  asArray(block['value'])
    .filter(isRecord)
    .forEach((element, index) => {
      const previous = entries.at(-1);
      if (index === 0 || element['type'] === ownElement || !previous) {
        startItem(element);
      } else {
        previous.item.content?.push(textBlock('paragraph', element, { textAlign }, ctx));
      }
    });
  if (entries.length === 0) {
    startItem(undefined);
  }

  return entries;
}

/**
 * Yoopta stores every list item as its own block with a flat `depth`; the
 * editor needs real nesting. Depths are made relative to the run's first item
 * and may only deepen one level at a time; a change of list type at the same
 * depth starts a new list beside the previous one.
 */
function buildLists(entries: ListEntry[]): JSONContent[] {
  const base = entries[0]?.depth ?? 0;
  let previous = -1;
  for (const entry of entries) {
    entry.depth = Math.min(Math.max(0, entry.depth - base), previous + 1);
    previous = entry.depth;
  }

  const roots: JSONContent[] = [];
  const stack: { kind: ListKind; list: JSONContent }[] = [];

  for (const entry of entries) {
    stack.length = Math.min(stack.length, entry.depth + 1);
    let level = stack[entry.depth];

    if (!level || level.kind !== entry.kind) {
      const list: JSONContent = { type: entry.kind, content: [] };
      if (entry.depth === 0) {
        roots.push(list);
      } else {
        // Depth is clamped, so the level above always exists and has an item.
        const parentItem = stack[entry.depth - 1]?.list.content?.at(-1);
        parentItem?.content?.push(list);
      }
      level = { kind: entry.kind, list };
      stack[entry.depth] = level;
      stack.length = entry.depth + 1;
    }

    level.list.content?.push(entry.item);
  }

  return roots;
}

function isListBlock(block: Json): boolean {
  return Object.prototype.hasOwnProperty.call(LIST_KINDS, String(block['type']));
}

// --- entry point --------------------------------------------------------------

function orderOf(block: Json): number {
  const order = isRecord(block['meta']) ? block['meta']['order'] : undefined;
  return typeof order === 'number' && Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER;
}

/** Blocks in document order, de-duplicated by id, malformed entries skipped. */
function collectBlocks(content: unknown, ctx: Context): Json[] {
  if (!isRecord(content)) {
    return [];
  }

  const candidates: { key: string; block: Json; index: number }[] = [];
  Object.entries(content).forEach(([key, block], index) => {
    if (isRecord(block) && typeof block['type'] === 'string' && Array.isArray(block['value'])) {
      candidates.push({ key, block, index });
    } else {
      count(ctx.report.dropped, 'block:malformed');
    }
  });
  candidates.sort((a, b) => orderOf(a.block) - orderOf(b.block) || a.index - b.index);

  const seen = new Set<string>();
  return candidates
    .filter(({ key, block }) => {
      const id = typeof block['id'] === 'string' && block['id'] ? block['id'] : key;
      if (seen.has(id)) {
        count(ctx.report.dropped, 'block:duplicate-id');
        return false;
      }
      seen.add(id);
      return true;
    })
    .map(({ block }) => block);
}

export function yooptaToDoc(content: unknown): YooptaConversion {
  const report: ConversionReport = { degraded: {}, dropped: {} };
  const ctx: Context = { report };
  const blocks = collectBlocks(content, ctx);
  const out: JSONContent[] = [];

  for (let index = 0; index < blocks.length;) {
    const block = blocks[index] as Json;
    if (isListBlock(block)) {
      const run: ListEntry[] = [];
      while (index < blocks.length && isListBlock(blocks[index] as Json)) {
        run.push(...listEntries(blocks[index] as Json, ctx));
        index += 1;
      }
      out.push(...buildLists(run));
      continue;
    }

    out.push(...convertBlock(block, ctx));
    index += 1;
  }

  return { doc: node('doc', null, out.length > 0 ? out : [node('paragraph')]), report };
}
