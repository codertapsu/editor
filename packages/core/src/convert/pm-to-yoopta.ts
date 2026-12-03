import type { JSONContent } from '@tiptap/core';

import { linkHref, positiveInt, safeHref, safeMediaSrc, shortString } from '../safety.js';
import { tocDepth } from '../schema/blocks.js';
import { dividerVariant } from '../schema/divider-style.js';
import { PALETTE_COLORS, YOOPTA_CELL_COLORS, paletteToken } from '../schema/palette.js';
import { cellVerticalAlign } from '../schema/table-presentation.js';
import { calloutVariant, imageRadius, mediaAlign, mediaFit } from '../schema/nodes.js';
import { embedSrc } from '../schema/embeds.js';

type Json = Record<string, unknown>;

/** A Yoopta block as Zira stores them: keyed by id, each holding one Slate tree. */
export interface YooptaBlock {
  id: string;
  type: string;
  value: Json[];
  meta: { order: number; depth: number; align?: string };
}

export interface DocToYooptaOptions {
  /** Prefix for the block and element ids, which are otherwise positional. */
  idPrefix?: string;
}

const LISTS: Record<string, { block: string; element: string }> = {
  bulletList: { block: 'BulletedList', element: 'bulleted-list' },
  orderedList: { block: 'NumberedList', element: 'numbered-list' },
  taskList: { block: 'TodoList', element: 'todo-list' },
};
const HEADINGS: Record<number, [string, string]> = {
  1: ['HeadingOne', 'heading-one'],
  2: ['HeadingTwo', 'heading-two'],
  3: ['HeadingThree', 'heading-three'],
};
const TEXTBLOCKS = new Set([
  'paragraph',
  'heading',
  'codeBlock',
  'detailsSummary',
  'tabTitle',
  'stepTitle',
]);
const MEDIA = new Set(['image', 'video', 'file', 'embed']);
const ALIGNMENTS = new Set(['center', 'right', 'justify']);
const LINK_PROPS = { target: '_blank', rel: 'noopener noreferrer nofollow' };

const attr = (node: JSONContent | undefined, key: string): unknown => node?.attrs?.[key];

/*
 * Old clients' Yoopta serializers interpolate props into HTML strings as
 * they are (`alt="${alt}"`, `objectFit="${fit}"`, a file's name between
 * tags), so every prop written for them is checked first: enums and numbers
 * through the schema's own validators, a URL with its quotes and angle
 * brackets percent-encoded, text without them.
 */
const URL_UNSAFE: Readonly<Record<string, string>> = {
  '"': '%22',
  "'": '%27',
  '<': '%3C',
  '>': '%3E',
};

function oldClientUrl(url: string | null): string | null {
  return url && url.replace(/["'<>]/g, (char) => URL_UNSAFE[char] ?? '');
}

function oldClientText(value: unknown, max?: number): string | undefined {
  return shortString(value, max)?.replace(/["<>]/g, '') || undefined;
}

const CODE_LANGUAGE = /^[a-z0-9][a-z0-9+#._-]{0,39}$/i;

function codeLanguage(value: unknown): string | undefined {
  return typeof value === 'string' && CODE_LANGUAGE.test(value) ? value : undefined;
}

/** Props without the keys a node did not set. */
function clean(props: Json): Json {
  return Object.fromEntries(
    Object.entries(props)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [key, isRecordValue(value) ? clean(value) : value]),
  );
}
const isRecordValue = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isInline = (node: Json) => typeof node['type'] === 'string' && !('text' in node);

/** Slate's rule: an inline element sits between text leaves, never at an edge or next to another. */
function slateChildren(nodes: Json[]): Json[] {
  const out: Json[] = [];
  for (const node of nodes) {
    const previous = out.at(-1);
    if (isInline(node) && (!previous || isInline(previous))) out.push({ text: '' });
    out.push(node);
  }
  const last = out.at(-1);
  if (!last || isInline(last)) out.push({ text: '' });
  return out;
}

function leafOf(node: JSONContent): Json {
  const leaf: Json = { text: node.text ?? '' };
  const highlight: Json = {};
  for (const mark of node.marks ?? []) {
    if (['bold', 'italic', 'underline', 'strike', 'code'].includes(mark.type))
      leaf[mark.type] = true;
    // Old clients write these into a style attribute as they are: only the
    // palette's own value of the colour's token goes, else no colour.
    if (mark.type === 'highlight') {
      const token = paletteToken(mark.attrs?.['color']);
      if (token) highlight['backgroundColor'] = PALETTE_COLORS[token].highlight;
    }
    if (mark.type === 'textStyle') {
      const token = paletteToken(mark.attrs?.['color']);
      if (token) highlight['color'] = PALETTE_COLORS[token].text;
    }
  }
  if (Object.keys(highlight).length > 0) leaf['highlight'] = highlight;
  return leaf;
}

/** The text leaves of an inline node of unknown type, marks kept. */
function leavesIn(node: JSONContent): Json[] {
  return (node.content ?? []).flatMap((child) =>
    child.type === 'text'
      ? [leafOf(child)]
      : child.type === 'hardBreak'
      ? [{ text: '\n' }]
      : leavesIn(child),
  );
}

/**
 * A text node's link and its title: where linkHref points it, as old clients
 * render it as it is. A bare host or email address stored as written (by
 * 0.3.0) goes as https or mailto; one linkHref refuses keeps its text alone.
 */
function linkOf(node: JSONContent): { href: string; title: string | null } | null {
  const mark = node.marks?.find((candidate) => candidate.type === 'link');
  const href = oldClientUrl(linkHref(mark?.attrs?.['href']));
  return href ? { href, title: oldClientText(mark?.attrs?.['title']) ?? null } : null;
}

const MEDIA_BLOCKS: Record<string, string> = {
  image: 'Image',
  video: 'Video',
  file: 'File',
  embed: 'Embed',
};

/**
 * Rows without a cell of their own (every column taken by a cell above,
 * after merges) left out, the rowspans that crossed them one shorter:
 * the same layout, without a row Yoopta could not hold.
 */
function withoutEmptyRows(rows: JSONContent[]): JSONContent[] {
  const empty = new Set(
    rows.flatMap((row, index) => ((row.content?.length ?? 0) === 0 ? [index] : [])),
  );
  if (empty.size === 0) return rows;

  return rows.flatMap((row, rowIndex) =>
    empty.has(rowIndex)
      ? []
      : [
          {
            ...row,
            content: (row.content ?? []).map((cell) => {
              const span = Number(attr(cell, 'rowspan')) || 1;
              let crossed = 0;
              for (let below = rowIndex + 1; below < rowIndex + span; below += 1) {
                if (empty.has(below)) crossed += 1;
              }
              return crossed > 0
                ? { ...cell, attrs: { ...cell.attrs, rowspan: span - crossed } }
                : cell;
            }),
          },
        ],
  );
}

/** Every text block inside a node, in order: what is left of a table cell's content. */
function textblocksIn(node: JSONContent | undefined): JSONContent[] {
  return (node?.content ?? []).flatMap((child) =>
    TEXTBLOCKS.has(child.type ?? '') ? [child] : textblocksIn(child),
  );
}

class YooptaBuilder {
  readonly value: Record<string, YooptaBlock> = {};
  private order = 0;
  private elements = 0;

  constructor(private readonly prefix: string) {}

  element(type: string, children: Json[], props?: Json): Json {
    this.elements += 1;
    const kept = props ? clean(props) : {};
    return {
      id: `${this.prefix}e${this.elements}`,
      type,
      children: children.length > 0 ? children : [{ text: '' }],
      ...(Object.keys(kept).length > 0 ? { props: kept } : {}),
    };
  }

  block(type: string, value: Json[], depth = 0, align?: unknown): void {
    const id = `${this.prefix}b${this.order}`;
    this.value[id] = {
      id,
      type,
      value,
      meta: {
        order: this.order,
        depth,
        ...(typeof align === 'string' && ALIGNMENTS.has(align) ? { align } : {}),
      },
    };
    this.order += 1;
  }

  /** ProseMirror inline content as Slate children: leaves, link and mention elements. */
  inlines(content: JSONContent[] | undefined): Json[] {
    const out: Json[] = [];
    // Cast, not annotated: an annotated `= null` stays narrowed to null in the loop.
    let link = null as { href: string; title: string | null; children: Json[] } | null;
    const linkElement = (open: NonNullable<typeof link>) =>
      this.element('link', slateChildren(open.children), {
        url: open.href,
        ...LINK_PROPS,
        ...(open.title ? { title: open.title } : {}),
      });

    for (const node of content ?? []) {
      const target = node.type === 'text' ? linkOf(node) : null;
      if (target?.href !== link?.href || target?.title !== link?.title) {
        if (link) out.push(linkElement(link));
        link = target ? { ...target, children: [] } : null;
      }
      const into = link ? link.children : out;
      if (node.type === 'text') into.push(leafOf(node));
      else if (node.type === 'hardBreak') into.push({ text: '\n' });
      else if (node.type !== 'mention') {
        // An inline node of a newer schema: its text, not nothing.
        into.push(...leavesIn(node));
      } else {
        into.push(
          this.element('mention', [{ text: '' }], {
            id: oldClientText(attr(node, 'id'), 128),
            name: oldClientText(attr(node, 'label')),
            type: oldClientText(attr(node, 'kind'), 32) ?? 'user',
            avatar: '',
            nodeType: 'inlineVoid',
          }),
        );
      }
    }
    if (link) out.push(linkElement(link));
    return slateChildren(out);
  }

  /**
   * Text blocks and media anywhere inside a container, as elements of their
   * own; an embed with no player here, as a paragraph linking to it.
   */
  contained(node: JSONContent | undefined): Json[] {
    const out: Json[] = [];
    for (const child of node?.content ?? []) {
      if (TEXTBLOCKS.has(child.type ?? ''))
        out.push(this.element('paragraph', this.inlines(child.content)));
      else if (MEDIA.has(child.type ?? '')) {
        const media = this.media(child) ?? (child.type === 'embed' ? this.embedLink(child) : null);
        if (media) out.push(media);
      } else out.push(...this.contained(child));
    }
    return out;
  }

  /**
   * The media anywhere inside a block Yoopta holds as text only (a tab's
   * panel, a step's body, a table's cells), as blocks of their own after it,
   * as for quotes and callouts: an old client, and the Yoopta value the
   * server stores while the notes switch is off, keep them.
   */
  mediaAfter(nodes: JSONContent[] | undefined): void {
    for (const node of nodes ?? []) {
      if (!MEDIA.has(node.type ?? '')) {
        this.mediaAfter(node.content);
        continue;
      }
      const media = this.media(node);
      if (media) {
        this.block(MEDIA_BLOCKS[node.type ?? ''] ?? 'Paragraph', [media], 0, attr(node, 'align'));
        continue;
      }
      const link = node.type === 'embed' ? this.embedLink(node) : null;
      if (link) this.block('Paragraph', [link]);
    }
  }

  /**
   * A media element, or null when it has no source an old client can safely
   * use: Yoopta renders src and href as they are. An embed outside the player
   * allowlist has no frame source either; see `embedLink`.
   */
  media(node: JSONContent): Json | null {
    const width = positiveInt(attr(node, 'width'));
    const height = positiveInt(attr(node, 'height'));
    const sizes = width || height ? { sizes: { width, height } } : {};
    switch (node.type) {
      case 'image': {
        const src = oldClientUrl(safeMediaSrc(attr(node, 'src')));
        return src
          ? this.element('image', [], {
              src,
              alt: oldClientText(attr(node, 'alt')),
              fit: mediaFit(attr(node, 'fit')) ?? undefined,
              ...sizes,
              alignment: mediaAlign(attr(node, 'align')) ?? undefined,
              borderRadius: imageRadius(attr(node, 'radius')) ?? undefined,
            })
          : null;
      }
      case 'video': {
        const src = oldClientUrl(safeMediaSrc(attr(node, 'src')));
        const autoplay = attr(node, 'autoplay') === true;
        return src
          ? this.element('video', [], {
              src,
              poster: oldClientUrl(safeMediaSrc(attr(node, 'poster'))),
              fit: mediaFit(attr(node, 'fit')) ?? undefined,
              ...sizes,
              alignment: mediaAlign(attr(node, 'align')) ?? undefined,
              settings: {
                controls: attr(node, 'controls') !== false,
                loop: attr(node, 'loop') === true,
                muted: attr(node, 'muted') === true || autoplay,
                autoPlay: autoplay,
              },
            })
          : null;
      }
      case 'file': {
        const src = oldClientUrl(safeMediaSrc(attr(node, 'src')));
        return src
          ? this.element('file', [], {
              src,
              name: oldClientText(attr(node, 'name')),
              size: positiveInt(attr(node, 'size')) ?? undefined,
              format: oldClientText(attr(node, 'format'), 32),
            })
          : null;
      }
      default: {
        const provider = attr(node, 'provider');
        const id = attr(node, 'providerId');
        // Yoopta frames `embedUrl` as it is: only ever one built from the allowlist.
        const embedUrl = embedSrc(provider, id);
        return embedUrl
          ? this.element('embed', [], {
              provider: {
                type: provider,
                id,
                url: oldClientUrl(safeHref(attr(node, 'url'))),
                embedUrl,
              },
              ...sizes,
              alignment: mediaAlign(attr(node, 'align')) ?? undefined,
            })
          : null;
      }
    }
  }

  /** An embed with no player in the allowlist, as a paragraph linking to it; null without a safe URL. */
  embedLink(node: JSONContent): Json | null {
    const url = oldClientUrl(safeHref(attr(node, 'url')));
    return url
      ? this.element(
          'paragraph',
          this.inlines([
            { type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] },
          ]),
        )
      : null;
  }

  list(node: JSONContent, depth: number): void {
    const kind = LISTS[node.type ?? ''] ?? { block: 'BulletedList', element: 'bulleted-list' };
    for (const item of node.content ?? []) {
      const [first, ...rest] = item.content ?? [];
      const leading = first && TEXTBLOCKS.has(first.type ?? '') ? first : undefined;
      const roots = [
        this.element(
          kind.element,
          this.inlines(leading?.content),
          kind.element === 'todo-list' ? { checked: attr(item, 'checked') === true } : undefined,
        ),
      ];
      const nested: JSONContent[] = [];
      for (const child of leading ? rest : item.content ?? []) {
        if (LISTS[child.type ?? '']) nested.push(child);
        else roots.push(...this.contained({ type: 'doc', content: [child] }));
      }
      this.block(kind.block, roots, depth);
      for (const sub of nested) this.list(sub, depth + 1);
    }
  }

  table(node: JSONContent): void {
    const rows = withoutEmptyRows(node.content ?? []);
    const isHeader = (cell: JSONContent | undefined) => cell?.type === 'tableHeader';
    const headerRow =
      (rows[0]?.content?.length ?? 0) > 0 && (rows[0]?.content ?? []).every(isHeader);
    const headerColumn = rows.length > 1 && rows.every((row) => isHeader(row.content?.[0]));
    // A width per column, as Yoopta keeps them; 0 is prosemirror-tables' "none".
    const widths = (rows[0]?.content ?? []).flatMap((cell) => {
      const colwidth = attr(cell, 'colwidth');
      const span = Number(attr(cell, 'colspan')) || 1;
      return Array.from({ length: span }, (_, index) =>
        Array.isArray(colwidth) && typeof colwidth[index] === 'number' && colwidth[index] > 0
          ? (colwidth[index] as number)
          : null,
      );
    });

    const rowElements = rows.map((row, rowIndex) =>
      this.element(
        'table-row',
        (row.content ?? []).map((cell, columnIndex) => {
          // Yoopta's cells hold text only: every text block in the cell, lists
          // included, becomes a line of it.
          const paragraphs = textblocksIn(cell);
          const inlines = paragraphs.flatMap((paragraph, index) => [
            ...(index > 0 ? [{ type: 'hardBreak' }] : []),
            ...(paragraph.content ?? []),
          ]);
          const colspan = attr(cell, 'colspan');
          const rowspan = attr(cell, 'rowspan');
          const covered = (headerRow && rowIndex === 0) || (headerColumn && columnIndex === 0);
          const align = [attr(cell, 'align'), attr(paragraphs[0], 'textAlign')].find((value) =>
            ALIGNMENTS.has(String(value)),
          );
          const background = paletteToken(attr(cell, 'background'));
          const color = paletteToken(attr(cell, 'color'));
          const props: Json = {
            ...(typeof colspan === 'number' && colspan > 1 ? { colSpan: colspan } : {}),
            ...(typeof rowspan === 'number' && rowspan > 1 ? { rowSpan: rowspan } : {}),
            ...(align ? { align } : {}),
            ...(isHeader(cell) && !covered ? { asHeader: true } : {}),
            ...(background ? { backgroundColor: YOOPTA_CELL_COLORS.background[background] } : {}),
            ...(color ? { color: YOOPTA_CELL_COLORS.text[color] } : {}),
            ...(cellVerticalAlign(attr(cell, 'verticalAlign'))
              ? { verticalAlign: attr(cell, 'verticalAlign') }
              : {}),
          };
          return this.element(
            'table-data-cell',
            this.inlines(inlines),
            Object.keys(props).length > 0 ? props : undefined,
          );
        }),
      ),
    );

    this.block('Table', [
      this.element('table', rowElements, {
        headerRow,
        headerColumn,
        // Yoopta wants a width for every column: its own default where none is set.
        ...(widths.some((width) => width !== null)
          ? { columnWidths: widths.map((width) => width ?? 200) }
          : {}),
        ...(attr(node, 'borderless') === true ? { bordered: false } : {}),
        ...(attr(node, 'compact') === true ? { compact: true } : {}),
      }),
    ]);
    // Yoopta's cells hold text only.
    this.mediaAfter(rows);
  }

  /** A carousel as Yoopta's: an item per slide, holding its image or its text. */
  carousel(node: JSONContent): void {
    const items = (node.content ?? []).map((slide, order) => {
      if (slide.type !== 'image') {
        return this.element('carousel-list-item', this.inlines(slide.content), { order });
      }
      const image = this.media(slide);
      return this.element('carousel-list-item', image ? [image] : [], { order });
    });
    // Yoopta has no aspect: it rides along in the container's props, which
    // Yoopta ignores, so converting back keeps it.
    const aspect = attr(node, 'aspect');
    this.block('Carousel', [
      this.element(
        'carousel-container',
        items,
        aspect && aspect !== '1:1' ? { aspect } : undefined,
      ),
    ]);
  }

  /**
   * Tabs as Yoopta's: a CodeGroup when every panel is one code block, else
   * Tabs, whose panels hold text only (a line per text block in the panel).
   * A heading's id is its tab's; panels refer to it. A code group's theme is
   * always Yoopta's default, github-dark: the per-block theme is not kept
   * (code follows the app's theme), so a round trip resets it.
   */
  tabs(node: JSONContent): void {
    const tabs = (node.content ?? []).filter((tab) => tab.type === 'tab');
    const titleOf = (tab: JSONContent) => tab.content?.find((child) => child.type === 'tabTitle');
    const panelOf = (tab: JSONContent) =>
      (tab.content ?? []).filter((child) => child.type !== 'tabTitle');
    const code =
      tabs.length > 0 &&
      tabs.every((tab) => {
        const panel = panelOf(tab);
        return panel.length === 1 && panel[0]?.type === 'codeBlock';
      });

    const headings = tabs.map((tab) =>
      this.element(
        code ? 'code-group-item-heading' : 'tabs-item-heading',
        this.inlines(titleOf(tab)?.content),
      ),
    );
    const ids = headings.map((heading) => String(heading['id']));

    if (code) {
      const contents = tabs.map((tab, index) => {
        const block = panelOf(tab)[0];
        const text = (block?.content ?? []).map((child) => child.text ?? '').join('');
        const language = attr(block, 'language');
        return this.element('code-group-content', [{ text }], {
          referenceId: ids[index],
          language: codeLanguage(language),
        });
      });
      this.block('CodeGroup', [
        this.element(
          'code-group-container',
          [this.element('code-group-list', headings), ...contents],
          { activeTabId: ids[0], theme: 'github-dark' },
        ),
      ]);
      return;
    }

    const contents = tabs.map((tab, index) => {
      const lines = textblocksIn({ type: 'tab', content: panelOf(tab) });
      const inlines = lines.flatMap((line, at) => [
        ...(at > 0 ? [{ type: 'hardBreak' }] : []),
        ...(line.content ?? []),
      ]);
      return this.element('tabs-item-content', this.inlines(inlines), { referenceId: ids[index] });
    });
    this.block('Tabs', [
      this.element('tabs-container', [this.element('tabs-list', headings), ...contents], {
        activeTabId: ids[0],
      }),
    ]);
    // Yoopta's panels hold text only.
    this.mediaAfter(tabs.flatMap(panelOf));
  }

  /** Steps as Yoopta's: an item per step, its title the heading, its body text in the content. */
  steps(node: JSONContent): void {
    const bodyOf = (step: JSONContent) =>
      (step.content ?? []).filter((child) => child.type !== 'stepTitle');
    const items = (node.content ?? []).map((step, order) => {
      const title = step.content?.find((child) => child.type === 'stepTitle');
      const lines = textblocksIn({ type: 'step', content: bodyOf(step) });
      const inlines = lines.flatMap((line, at) => [
        ...(at > 0 ? [{ type: 'hardBreak' }] : []),
        ...(line.content ?? []),
      ]);
      return this.element(
        'step-list-item',
        [
          this.element('step-list-item-heading', this.inlines(title?.content)),
          this.element('step-list-item-content', this.inlines(inlines)),
        ],
        { order },
      );
    });
    this.block('Steps', [this.element('step-container', [this.element('step-list', items)])]);
    // Yoopta's step bodies hold text only.
    this.mediaAfter((node.content ?? []).flatMap(bodyOf));
  }

  details(node: JSONContent): void {
    const summary = node.content?.find((child) => child.type === 'detailsSummary');
    const content = node.content?.find((child) => child.type === 'detailsContent');
    const body = this.contained(content);
    this.block('Accordion', [
      this.element('accordion-list', [
        this.element(
          'accordion-list-item',
          [
            this.element('accordion-list-item-heading', this.inlines(summary?.content)),
            this.element('accordion-list-item-content', body),
          ],
          { isExpanded: attr(node, 'open') === true },
        ),
      ]),
    ]);
  }

  top(node: JSONContent): void {
    const indent = attr(node, 'indent');
    const depth = typeof indent === 'number' && indent > 0 ? indent : 0;
    const align = attr(node, 'textAlign');

    switch (node.type) {
      case 'paragraph':
        return this.block(
          'Paragraph',
          [this.element('paragraph', this.inlines(node.content))],
          depth,
          align,
        );
      case 'heading': {
        const level = Number(attr(node, 'level'));
        const [block, element] = HEADINGS[Math.min(3, Math.max(1, level || 1))] ?? HEADINGS[3]!;
        return this.block(block, [this.element(element, this.inlines(node.content))], depth, align);
      }
      case 'blockquote':
      case 'callout': {
        const elements = this.contained(node);
        const lines = elements.filter((element) => element['type'] === 'paragraph');
        const [first, ...rest] = lines.length > 0 ? lines : [this.element('paragraph', [])];
        const leading = this.element(
          node.type,
          (first?.['children'] as Json[] | undefined) ?? [],
          node.type === 'callout' ? { theme: calloutVariant(attr(node, 'variant')) } : undefined,
        );
        this.block(node.type === 'callout' ? 'Callout' : 'Blockquote', [leading, ...rest]);
        // Yoopta's quote and callout hold text only: their media follows them.
        for (const media of elements.filter((element) => element['type'] !== 'paragraph')) {
          this.block(MEDIA_BLOCKS[String(media['type'])] ?? 'Paragraph', [media]);
        }
        return;
      }
      case 'codeBlock': {
        const text = (node.content ?? []).map((child) => child.text ?? '').join('');
        const language = attr(node, 'language');
        return this.block('Code', [
          this.element('code', [{ text }], codeLanguage(language) ? { language } : undefined),
        ]);
      }
      case 'horizontalRule': {
        const variant = dividerVariant(attr(node, 'variant'));
        const color = paletteToken(attr(node, 'color'));
        return this.block('Divider', [
          this.element('divider', [], {
            theme: variant ?? 'solid',
            // Yoopta's divider takes a hex colour: the palette's text one.
            color: color ? PALETTE_COLORS[color].text : '#EFEFEE',
          }),
        ]);
      }
      case 'bulletList':
      case 'orderedList':
      case 'taskList':
        return this.list(node, 0);
      case 'table':
        return this.table(node);
      case 'details':
        return this.details(node);
      case 'carousel':
        return this.carousel(node);
      case 'tabs':
        return this.tabs(node);
      case 'steps':
        return this.steps(node);
      case 'tableOfContents': {
        const depth = tocDepth(attr(node, 'depth'));
        const title = attr(node, 'title');
        return this.block('TableOfContents', [
          this.element('table-of-contents', [], {
            depth,
            title: oldClientText(title, 120) ?? 'Table of Contents',
            headingTypes: ['HeadingOne', 'HeadingTwo', 'HeadingThree'].slice(0, depth),
            showNumbers: attr(node, 'numbered') === true,
            collapsible: attr(node, 'collapsible') === true,
            nodeType: 'void',
          }),
        ]);
      }
      case 'image':
      case 'video':
      case 'file':
      case 'embed': {
        const media = this.media(node);
        // Yoopta's HTML export read a block's alignment from its meta.
        if (media) {
          return this.block(
            MEDIA_BLOCKS[node.type] ?? 'Paragraph',
            [media],
            0,
            attr(node, 'align'),
          );
        }
        const link = node.type === 'embed' ? this.embedLink(node) : null;
        if (link) this.block('Paragraph', [link]);
        return;
      }
      default: {
        // Anything else keeps its text, a paragraph per text block, and its media.
        for (const element of this.contained(node)) {
          this.block(MEDIA_BLOCKS[String(element['type'])] ?? 'Paragraph', [element]);
        }
      }
    }
  }
}

/**
 * A document back as a Yoopta value — for builds that still run Yoopta (an old
 * client's read-only view of a migrated note), for rollback, and to check that
 * conversion is stable. yooptaToDoc(docToYoopta(doc)) gives `doc` back, except
 * that adjacent lists of one kind merge and an item's paragraphs move before
 * its nested list.
 */
export function docToYoopta(
  doc: JSONContent,
  options: DocToYooptaOptions = {},
): Record<string, YooptaBlock> {
  const builder = new YooptaBuilder(options.idPrefix ?? '');
  for (const node of doc.content ?? []) builder.top(node);
  return builder.value;
}
