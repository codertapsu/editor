import {
  carouselAspect,
  cellVerticalAlign,
  contentToDoc,
  dividerVariant,
  embedFrame,
  IMAGE_FITS,
  imageRadius,
  isReferenceKind,
  lowerDoc,
  MAX_INDENT,
  mediaAlign,
  paletteToken,
  requiredSchema,
  safeHref,
  safeMediaSrc,
} from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';

import type { RichContentOptions } from './models/rich-content-options.model.js';
import type { RichContentTexts } from './models/rich-content-texts.model.js';
import type { TocEntry } from './models/toc-entry.model.js';
import { chipIcon } from './chip-icon.js';
import { codeLanguageClass } from './code-language-class.js';
import { linkAloneIn, mayPreview } from './link-alone.js';
import { ENGLISH_TEXTS, fill } from './rich-content-texts.js';
import { plainText, todoName } from './todo-name.js';
import { tocEntries } from './toc-entries.js';

/**
 * Read-only HTML for a stored editor value, in any shape editor-core reads:
 * Yoopta's HTML with its JSON blob, bare HTML, plain text, a Yoopta value or
 * a zdoc document. editor-core reads it into a schema-valid document; this
 * writes that document as markup made for display.
 *
 * The markup is class-based on purpose, so that a strict sanitizer passes it
 * unchanged. Angular's (plain `[innerHTML]`), for one, keeps `class`, `role`,
 * `aria-*` and validated URLs but drops `style`, `data-*` and `<input>` — so a
 * to-do's state is a class and an ARIA checkbox, not a form control. A text
 * color or a highlight is its palette token as a class (`zdoc-color-red`,
 * `zdoc-highlight-blue`), which each theme colors. An embed is a card, a link
 * to it: a sanitizer keeps no iframe, so the interactive part builds the
 * player in code when the card is tapped (buildEmbedPlayer). An audio file
 * is its card and a player under it, which loads nothing until it is
 * played. A code block's language is a class too (`zdoc-lang-<slug>`),
 * which the highlighter reads. Text and attributes are escaped here, and
 * URLs validated again, before the sanitizer sees anything. `texts` are the
 * view's own words (a table of contents' default title) in the reader's
 * language; `options`, what the page lends it, such as where a chip leads.
 */
export function renderRichContent(
  value: unknown,
  texts: RichContentTexts = ENGLISH_TEXTS,
  options: RichContentOptions = {},
): string {
  return docToDisplayHtml(contentToDoc(value).doc, DRAWN_SCHEMA, texts, options);
}

const ALIGNMENTS = new Set(['center', 'right', 'justify']);
// A table cell's own alignment (Tiptap's `align`); left is the default.
const CELL_ALIGNMENTS = new Set(['center', 'right']);
const CALLOUT_VARIANTS = new Set(['default', 'info', 'success', 'warning', 'error']);
const MARK_TAGS: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
};
// Outermost first, so nesting is the same whatever order marks are stored in.
const MARK_ORDER = ['link', 'bold', 'italic', 'underline', 'strike', 'textStyle', 'highlight', 'code'];

const escapeText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (value: string) => escapeText(value).replace(/"/g, '&quot;');

type AttrValue = string | number | boolean | null | undefined;

/**
 * Audio a browser plays, by a file's extension. Not .webm, which is most
 * often a video: a WebM file is audio only where its format says so.
 */
const AUDIO_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'weba']);
/** The same, as the subtypes of the MIME types an app may store as a file's format. */
const AUDIO_SUBTYPES = new Set([
  ...AUDIO_EXTENSIONS,
  'mpeg',
  'mp4',
  'x-m4a',
  'x-aac',
  'x-wav',
  'wave',
  'vnd.wave',
  'x-flac',
  'webm',
]);

/**
 * Whether a file is audio: by its format where it states one, which
 * decides, a MIME type (so audio/webm is audio and video/ogg is not) or an
 * extension (so a file stated a PDF is no player, whatever its name says);
 * else by its name's extension (its address's, without a name).
 */
export function isAudioFile(format: unknown, name: string): boolean {
  const stated = typeof format === 'string' ? format.trim().toLowerCase() : '';
  if (stated.includes('/')) {
    // Its parameters (;codecs=opus) aside.
    const [type, subtype] = stated.split(';')[0].trim().split('/');
    return type === 'audio' && AUDIO_SUBTYPES.has(subtype);
  }
  if (stated) {
    return AUDIO_EXTENSIONS.has(stated.replace(/^\./, ''));
  }
  const extension = /\.([a-z0-9]+)$/i.exec(name.split(/[?#]/)[0])?.[1]?.toLowerCase() ?? '';
  return AUDIO_EXTENSIONS.has(extension);
}

/** ` name="value"` for every set attribute; `true` writes the bare name. */
function attrs(map: Record<string, AttrValue>): string {
  return Object.entries(map)
    .filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '')
    .map(([name, value]) => (value === true ? ` ${name}` : ` ${name}="${escapeAttr(String(value))}"`))
    .join('');
}

const attr = (node: JSONContent, key: string): unknown => node.attrs?.[key];
const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

// Schema 2's settings read by the rules editor-core's nodes read them by
// (its mediaFlag, mediaFit and tableOption, which it does not export): the
// read view draws exactly the values the editor stamps as schema 2.
const flag = (value: unknown): boolean => value === true || value === '' || value === 'true';
const fit = (value: unknown): string | null =>
  (IMAGE_FITS as readonly unknown[]).includes(value) ? String(value) : null;
const option = (value: unknown): boolean => value === true;

/** The classes set, space-separated; null when there are none. */
const classes = (...names: (string | false | null | undefined)[]): string | null =>
  names.filter(Boolean).join(' ') || null;

/** A heading, as a table of contents lists it. */
interface Heading {
  level: number;
  text: string;
}

/**
 * What drawing a document takes beyond its nodes: its headings, for a table
 * of contents, the view's words, and what the page lends. And whether there
 * is room for a card: not in a list or a table cell.
 */
interface Draw {
  headings: readonly Heading[];
  texts: RichContentTexts;
  options: RichContentOptions;
  cards: boolean;
}

/** Draws what is in a list's item or a table's cell: a list of addresses stays one. */
const withoutCards = (draw: Draw): Draw => ({ ...draw, cards: false });

/**
 * Whether a paragraph is a link alone on its line which a page may be asked
 * about: marked so, for linkCards to make a card of once the page has said
 * what it is.
 */
function isCard(paragraph: JSONContent, draw: Draw): boolean {
  const href = draw.cards ? safeHref(linkAloneIn(paragraph)) : null;

  return href !== null && mayPreview(href);
}

const headingLevel = (node: JSONContent): number => Math.min(3, Math.max(1, Number(attr(node, 'level')) || 1));

function blockClass(node: JSONContent, ...base: string[]): string | null {
  const classes = [...base];
  const align = attr(node, 'textAlign');
  if (typeof align === 'string' && ALIGNMENTS.has(align)) {
    classes.push(`zdoc-align-${align}`);
  }
  const indent = positive(attr(node, 'indent'));
  if (indent) {
    classes.push(`zdoc-indent-${Math.min(indent, MAX_INDENT)}`);
  }
  return classes.length > 0 ? classes.join(' ') : null;
}

function text(node: JSONContent): string {
  let html = escapeText(node.text ?? '');
  const marks = [...(node.marks ?? [])].sort((a, b) => MARK_ORDER.indexOf(b.type) - MARK_ORDER.indexOf(a.type));
  for (const mark of marks) {
    const tag = MARK_TAGS[mark.type];
    if (tag) {
      html = `<${tag}>${html}</${tag}>`;
    } else if (mark.type === 'textStyle') {
      // Its color as a palette token; one that is not a color draws nothing.
      const token = paletteToken(mark.attrs?.['color']);
      if (token) {
        html = `<span class="zdoc-color-${token}">${html}</span>`;
      }
    } else if (mark.type === 'highlight') {
      const token = paletteToken(mark.attrs?.['color']);
      html = `<mark${attrs({ class: token ? `zdoc-highlight-${token}` : null })}>${html}</mark>`;
    } else if (mark.type === 'link') {
      const href = safeHref(mark.attrs?.['href']);
      if (href) {
        html = `<a${attrs({ class: 'zdoc-link', href, target: '_blank', rel: 'noopener noreferrer nofollow' })}>${html}</a>`;
      }
    }
  }
  return html;
}

/**
 * Where a chip leads, as the page says (RichContentOptions.referenceUrl), if a
 * link may lead there; null for one that leads nowhere. The page is asked for
 * the chips the editor asks a host to open, and for no other: a person's, or
 * one of REFERENCE_KINDS, with an id editor-core keeps whole. An id may still be
 * one the page throws for (encodeURIComponent does, on half a surrogate
 * pair): that chip leads nowhere, and the document around it is drawn.
 */
function referenceHref(node: JSONContent, { options }: Draw): string | null {
  const kind = attr(node, 'kind') ?? 'user';
  const id = attr(node, 'id');
  if (typeof id !== 'string' || id === '' || id.length > 128) {
    return null;
  }
  if (kind !== 'user' && !isReferenceKind(kind)) {
    return null;
  }

  try {
    return safeHref(options.referenceUrl?.({ kind, id }));
  } catch {
    return null;
  }
}

/**
 * A chip's id as a class, for liveChips to read: the one thing a sanitizer
 * keeps that can hold it. None for one no host is asked about (see
 * referenceHref), nor for half a surrogate pair, which nothing can write.
 */
function referenceClass(id: unknown): string | null {
  if (typeof id !== 'string' || id === '' || id.length > 128) {
    return null;
  }
  try {
    return `zdoc-ref-${encodeURIComponent(id)}`;
  } catch {
    return null;
  }
}

/**
 * A mention, drawn by its kind as the editor draws it, in classes a sanitizer
 * keeps: one of REFERENCE_KINDS (a task, a note, an event…) or a day as its
 * icon and its stored label (`zdoc-mention zdoc-mention--task zdoc-ref-<id>`);
 * a person, and a kind the read view does not know, as "@Name". A link where
 * the page says where it leads. The label is the one stored with the chip:
 * what a host's resolve says of a task or a note now, and whether a day has
 * passed, is drawn once it is on the page (liveChips).
 */
function mention(node: JSONContent, draw: Draw): string {
  const kind = attr(node, 'kind');
  const icon = chipIcon(kind);
  const href = referenceHref(node, draw);
  const tag = href ? 'a' : 'span';
  if (!icon) {
    const label = attr(node, 'label') ?? attr(node, 'id');
    return `<${tag}${attrs({ class: 'zdoc-mention', href })}>@${escapeText(String(label ?? ''))}</${tag}>`;
  }
  // A chip without a label shows its id, as the editor's does.
  const label = escapeText(String(attr(node, 'label') || attr(node, 'id') || ''));
  return (
    `<${tag}${attrs({ class: classes('zdoc-mention', `zdoc-mention--${String(kind)}`, referenceClass(attr(node, 'id'))), href })}>` +
    `<span class="zdoc-icon zdoc-icon--${icon} zdoc-mention__icon" aria-hidden="true"></span>${label}</${tag}>`
  );
}

function inline(content: JSONContent[] | undefined, draw: Draw): string {
  return (content ?? [])
    .map((node) => {
      switch (node.type) {
        case 'text':
          return text(node);
        case 'hardBreak':
          return '<br>';
        case 'mention':
          return mention(node, draw);
        default:
          return inline(node.content, draw);
      }
    })
    .join('');
}

function blocks(content: JSONContent[] | undefined, draw: Draw): string {
  return (content ?? []).map((node) => block(node, draw)).join('');
}

/**
 * Every heading of a document, in the order it is drawn: the n-th is the
 * n-th h1, h2 or h3 of its markup, which a table of contents' entry names.
 */
function headingsOf(node: JSONContent, into: Heading[] = []): Heading[] {
  if (node.type === 'heading') {
    into.push({ level: headingLevel(node), text: plainText(node.content).trim() });
  }
  node.content?.forEach((child) => headingsOf(child, into));
  return into;
}

/**
 * The entries as nested lists. Each names its heading by its place in the
 * markup (`zdoc-toc-to-<n>`), the one thing the sanitizer keeps that can:
 * plain text without script, a button to the heading once the component
 * wires it (interactive-blocks). A list without bullets says it is a list
 * (role), which Safari stops saying otherwise.
 */
function tocList(entries: readonly TocEntry[]): string {
  const items = entries.map(
    (entry) =>
      `<li class="zdoc-toc__item"><span class="zdoc-toc__entry zdoc-toc-to-${entry.index}">${escapeText(entry.text)}</span>` +
      `${entry.children.length > 0 ? tocList(entry.children) : ''}</li>`,
  );
  return `<ol class="zdoc-toc__list" role="list">${items.join('')}</ol>`;
}

/**
 * Tabs (schema 2), each tab's title over its panel: how they read without
 * script, all panels in order. The component makes the titles a row of tabs
 * over the one panel shown (interactive-blocks). A code group is tabs whose
 * every panel is one code block, drawn flush. A tab without a title is
 * named by its number, as its tab will be.
 */
function tabs(node: JSONContent, draw: Draw): string {
  const all = (node.content ?? []).filter((child) => child.type === 'tab');
  const bodies = all.map((tab) => (tab.content ?? []).filter((child) => child.type !== 'tabTitle'));
  const code = bodies.length > 0 && bodies.every((body) => body.length === 1 && body[0].type === 'codeBlock');
  const sections = all.map((tab, index) => {
    const title = plainText(tab.content?.find((child) => child.type === 'tabTitle')?.content).trim();
    const name = title || fill(draw.texts.tab, { number: index + 1 });
    return (
      `<div class="zdoc-tab"><p class="zdoc-tab__title">${escapeText(name)}</p>` +
      `<div class="zdoc-tab__panel">${blocks(bodies[index], draw)}</div></div>`
    );
  });
  return `<div${attrs({ class: classes('zdoc-tabs', code && 'zdoc-tabs--code') })}>${sections.join('')}</div>`;
}

/**
 * A table of contents (schema 2): the document's headings down to its
 * depth, nested by level, numbered as the editor numbers them (1., 1.1.)
 * when it says so, in a section that folds when it says so. A landmark,
 * named by its title or the view's own ("Contents", "Mục lục"). Headings
 * without text are left out.
 */
function tableOfContents(node: JSONContent, draw: Draw): string {
  const stored = attr(node, 'title');
  const title = (typeof stored === 'string' && stored.trim().slice(0, 120)) || draw.texts.contents;
  const entries = tocEntries(draw.headings, attr(node, 'depth'));
  const list = entries.length > 0 ? tocList(entries) : '';
  const body = flag(attr(node, 'collapsible'))
    ? `<details class="zdoc-toc__details" open><summary class="zdoc-toc__title">${escapeText(title)}</summary>${list}</details>`
    : `<p class="zdoc-toc__title">${escapeText(title)}</p>${list}`;
  return `<nav${attrs({
    class: classes('zdoc-toc', flag(attr(node, 'numbered')) && 'zdoc-toc--numbered'),
    'aria-label': title,
  })}>${body}</nav>`;
}

/**
 * A header cell names its column (first row) or its row (first cell of a
 * later row). Its colors are palette tokens, its vertical alignment middle or
 * bottom (schema 2).
 */
function cell(node: JSONContent, tag: 'th' | 'td', scope: 'col' | 'row' | null, draw: Draw): string {
  const colspan = positive(attr(node, 'colspan'));
  const rowspan = positive(attr(node, 'rowspan'));
  const align = attr(node, 'align');
  const background = paletteToken(attr(node, 'background'));
  const color = paletteToken(attr(node, 'color'));
  const valign = cellVerticalAlign(attr(node, 'verticalAlign'));
  return `<${tag}${attrs({
    class: classes(
      typeof align === 'string' && CELL_ALIGNMENTS.has(align) && `zdoc-align-${align}`,
      background && `zdoc-cell-bg-${background}`,
      color && `zdoc-cell-color-${color}`,
      valign && `zdoc-valign-${valign}`,
    ),
    colspan: colspan && colspan > 1 ? colspan : null,
    rowspan: rowspan && rowspan > 1 ? rowspan : null,
    scope: tag === 'th' ? scope : null,
  })}>${blocks(node.content, withoutCards(draw))}</${tag}>`;
}

/** The narrowest an automatic column gets once others have widths: the editor's narrowest cell. */
const CELL_MIN_WIDTH = 96;

/**
 * Column widths, read from the first row as the editor draws them, as
 * <col width> (the sanitizer drops `style`). Once any column has a width the
 * layout is fixed, as in the editor, or the browser would treat the widths
 * as preferences and squeeze the columns back. As in the editor, the columns
 * with a width keep it, and the automatic ones share what is left: the
 * table's `width` is its narrowest (each automatic column at least the
 * narrowest cell), and with automatic columns it stretches to the content's
 * width (`fill`). Without any width, columns size to their content.
 */
function columns(table: JSONContent): { colgroup: string; width: number | null; fill: boolean } {
  const widths: (number | null)[] = [];
  for (const first of table.content?.[0]?.content ?? []) {
    const stored = attr(first, 'colwidth');
    const span = positive(attr(first, 'colspan')) ?? 1;
    for (let index = 0; index < span; index += 1) {
      widths.push(positive(Array.isArray(stored) ? stored[index] : null));
    }
  }
  if (widths.every((width) => width === null)) {
    return { colgroup: '', width: null, fill: false };
  }
  return {
    colgroup: `<colgroup>${widths.map((width) => `<col${attrs({ width })}>`).join('')}</colgroup>`,
    width: widths.reduce<number>((sum, width) => sum + (width ?? CELL_MIN_WIDTH), 0),
    fill: widths.some((width) => width === null),
  };
}

function tableRows(table: JSONContent, draw: Draw): string {
  return (table.content ?? [])
    .map(
      (row, rowIndex) =>
        `<tr>${(row.content ?? [])
          .map((node, cellIndex) =>
            node.type === 'tableHeader'
              ? cell(node, 'th', rowIndex === 0 ? 'col' : cellIndex === 0 ? 'row' : null, draw)
              : node.type === 'tableCell'
                ? cell(node, 'td', null, draw)
                : '',
          )
          .join('')}</tr>`,
    )
    .join('');
}

function block(node: JSONContent, draw: Draw): string {
  switch (node.type) {
    case 'paragraph': {
      const body = inline(node.content, draw);
      return `<p${attrs({ class: blockClass(node, ...(isCard(node, draw) ? ['zdoc-link-alone'] : [])) })}>${body || '<br>'}</p>`;
    }
    case 'heading': {
      const level = headingLevel(node);
      return `<h${level}${attrs({ class: blockClass(node) })}>${inline(node.content, draw)}</h${level}>`;
    }
    case 'blockquote':
      return `<blockquote class="zdoc-quote">${blocks(node.content, draw)}</blockquote>`;
    case 'callout': {
      const variant = String(attr(node, 'variant'));
      const kind = CALLOUT_VARIANTS.has(variant) ? variant : 'default';
      return `<div class="zdoc-callout zdoc-callout--${kind}">${blocks(node.content, draw)}</div>`;
    }
    case 'codeBlock': {
      const code = (node.content ?? []).map((child) => child.text ?? '').join('');
      // The language as a class: the component highlights it, lazily (code-highlighter).
      return `<pre class="zdoc-code"><code${attrs({ class: codeLanguageClass(attr(node, 'language')) })}>${escapeText(code)}</code></pre>`;
    }
    case 'horizontalRule': {
      // Its line and its color (schema 2); a plain line otherwise.
      const variant = dividerVariant(attr(node, 'variant'));
      const color = paletteToken(attr(node, 'color'));
      return `<hr${attrs({ class: classes('zdoc-rule', variant && `zdoc-rule--${variant}`, color && `zdoc-rule-color-${color}`) })}>`;
    }
    case 'bulletList':
      return `<ul class="zdoc-list">${blocks(node.content, draw)}</ul>`;
    case 'orderedList': {
      const start = positive(attr(node, 'start'));
      return `<ol${attrs({ class: 'zdoc-list', start: start && start > 1 ? start : null })}>${blocks(node.content, draw)}</ol>`;
    }
    case 'listItem':
      return `<li>${blocks(node.content, withoutCards(draw))}</li>`;
    case 'taskList':
      return `<ul class="zdoc-tasks">${blocks(node.content, draw)}</ul>`;
    case 'taskItem': {
      const checked = attr(node, 'checked') === true;
      // A state to read, not a control: no tabindex, read-only. Named by the
      // item's own line, as the editor names its checkbox (todoName).
      const box = `<span${attrs({
        class: 'zdoc-task__box',
        role: 'checkbox',
        'aria-checked': String(checked),
        'aria-readonly': 'true',
        'aria-label': todoName(node.content?.[0]) || draw.texts.todoEmpty,
      })}></span>`;
      return `<li class="zdoc-task${checked ? ' zdoc-task--checked' : ''}">${box}<div class="zdoc-task__body">${blocks(node.content, withoutCards(draw))}</div></li>`;
    }
    case 'table': {
      const { colgroup, width, fill } = columns(node);
      const wrapper = classes(
        'zdoc-table',
        option(attr(node, 'borderless')) && 'zdoc-table--borderless',
        option(attr(node, 'compact')) && 'zdoc-table--compact',
      );
      return `<div${attrs({ class: wrapper })}><table${attrs({ class: fill ? 'zdoc-fill' : null, width })}>${colgroup}<tbody>${tableRows(node, draw)}</tbody></table></div>`;
    }
    case 'details': {
      const summary = node.content?.find((child) => child.type === 'detailsSummary');
      const body = node.content?.find((child) => child.type === 'detailsContent');
      return `<details${attrs({ class: 'zdoc-details', open: attr(node, 'open') === true })}><summary>${inline(summary?.content, draw)}</summary><div class="zdoc-details__body">${blocks(body?.content, draw)}</div></details>`;
    }
    case 'image': {
      const src = safeMediaSrc(attr(node, 'src'));
      if (!src) {
        return '';
      }
      // Where it sits and how round its corners are (schema 2).
      const align = mediaAlign(attr(node, 'align'));
      const radius = imageRadius(attr(node, 'radius'));
      const alt = attr(node, 'alt');
      // Its description, or none (alt=""): a screen reader then skips it
      // rather than reading out its address.
      return `<img${attrs({
        class: classes(
          'zdoc-image',
          attr(node, 'fit') === 'cover' && 'zdoc-image--cover',
          align && `zdoc-media--${align}`,
          radius ? `zdoc-radius-${radius}` : null,
        ),
        src,
      })} alt="${escapeAttr(typeof alt === 'string' ? alt : '')}"${attrs({
        width: positive(attr(node, 'width')),
        height: positive(attr(node, 'height')),
      })}>`;
    }
    case 'video': {
      const src = safeMediaSrc(attr(node, 'src'));
      if (!src) {
        return '';
      }
      // Its stored width, as a picture's: the stylesheet caps it at the column.
      // Its playback (schema 2): one that plays by itself is never marked
      // autoplay here, or it would start before anything could stop it; the
      // component plays it, silently and only on screen, where the reader
      // allows (interactive-blocks). Only its metadata loads before. One
      // without controls keeps them here, so it still plays without script;
      // the component takes them off and plays or pauses it on a tap.
      const align = mediaAlign(attr(node, 'align'));
      const fitted = fit(attr(node, 'fit'));
      const autoplay = flag(attr(node, 'autoplay'));
      const bare = attr(node, 'controls') === false;
      return `<video${attrs({
        class: classes(
          'zdoc-video',
          align && `zdoc-media--${align}`,
          fitted && `zdoc-video--${fitted}`,
          autoplay && 'zdoc-video--autoplay',
          bare && 'zdoc-video--bare',
        ),
        src,
        poster: safeMediaSrc(attr(node, 'poster')),
        width: positive(attr(node, 'width')),
        height: positive(attr(node, 'height')),
        controls: true,
        loop: flag(attr(node, 'loop')),
        muted: flag(attr(node, 'muted')) || autoplay,
        preload: 'metadata',
      })}></video>`;
    }
    case 'file': {
      const href = safeMediaSrc(attr(node, 'src'));
      if (!href) {
        return '';
      }
      const name = typeof attr(node, 'name') === 'string' ? (attr(node, 'name') as string) : href;
      const card = `<p class="zdoc-file-row"><a${attrs({ class: 'zdoc-file', href, download: name })}>${escapeText(name)}</a></p>`;
      // An audio file plays where it is too: a player under its card, named
      // by the file, that loads nothing before it is played (preload none).
      return isAudioFile(attr(node, 'format'), name)
        ? `${card}<audio${attrs({ class: 'zdoc-audio', src: href, controls: true, preload: 'none', 'aria-label': name })}></audio>`
        : card;
    }
    case 'embed': {
      const href = safeHref(attr(node, 'url'));
      if (!href) {
        return '';
      }
      const link = attrs({ target: '_blank', rel: 'noopener noreferrer nofollow' });
      // Where it sits (schema 2).
      const align = mediaAlign(attr(node, 'align'));
      const row = attrs({ class: classes('zdoc-embed-row', align && `zdoc-embed-row--${align}`) });
      // A player editor-core can build: a card to tap. Anything else: its link.
      const frame = embedFrame(attr(node, 'provider'), attr(node, 'providerId'));
      if (!frame) {
        return `<p${row}><a${attrs({ class: 'zdoc-link', href })}${link}>${escapeText(href)}</a></p>`;
      }
      return (
        `<p${row}><a${attrs({ class: 'zdoc-embed', href })}${link}>` +
        '<span class="zdoc-icon zdoc-icon--play-circle zdoc-embed__icon" aria-hidden="true"></span>' +
        `<span class="zdoc-embed__name">${escapeText(frame.title)}</span>` +
        `<span class="zdoc-embed__link">${escapeText(href)}</span></a></p>`
      );
    }
    case 'steps':
      // Numbered from the order, as the editor numbers them; a list that
      // says it is one (role), its numbers drawn by the stylesheet.
      return `<ol class="zdoc-steps" role="list">${blocks(node.content, draw)}</ol>`;
    case 'step': {
      const title = node.content?.find((child) => child.type === 'stepTitle');
      const body = node.content?.filter((child) => child !== title);
      return `<li class="zdoc-step"><p class="zdoc-step__title">${inline(title?.content, draw)}</p>${blocks(body, draw)}</li>`;
    }
    case 'tableOfContents':
      return tableOfContents(node, draw);
    case 'tabs':
      return tabs(node, draw);
    case 'carousel': {
      // Slides side by side, one in view at a time: a strip to swipe, which
      // snaps to each, every slide the carousel's shape. The component adds
      // the buttons and the count (interactive-blocks). A slide that draws
      // nothing (a picture without a source) is left out.
      const aspect = carouselAspect(attr(node, 'aspect')).replace(':', '-');
      const slides = (node.content ?? [])
        .map((slide) => block(slide, draw))
        .filter((html) => html !== '')
        .map((html) => `<div class="zdoc-carousel__slide">${html}</div>`);
      return slides.length > 0
        ? `<div class="zdoc-carousel zdoc-carousel--${aspect}"><div class="zdoc-carousel__track">${slides.join('')}</div></div>`
        : '';
    }
    default:
      return blocks(node.content, draw);
  }
}

/**
 * The newest schema this view draws: all of editor-core 0.3.0's, schema 2's
 * blocks (steps, tabs and code groups, the carousel, a table of contents)
 * and settings included. A document needing a newer one is drawn in this
 * one's form (lowerDoc), every word still shown. Raise it with each schema
 * this view learns to draw.
 */
const DRAWN_SCHEMA = 2;

/**
 * A schema-valid document as display markup (see renderRichContent). What
 * needs a schema newer than `drawn` is lowered to it first.
 */
export function docToDisplayHtml(
  doc: JSONContent,
  drawn: number = DRAWN_SCHEMA,
  texts: RichContentTexts = ENGLISH_TEXTS,
  options: RichContentOptions = {},
): string {
  const shown = requiredSchema(doc) > drawn ? lowerDoc(doc, drawn) : doc;

  return blocks(shown.content, { headings: headingsOf(shown), texts, options, cards: true });
}
