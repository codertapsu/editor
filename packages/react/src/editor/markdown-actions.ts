import { chipAsText } from '@codertapsu/editor-core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';

import type { EditorMarkdown } from '../models/editor-markdown.model.js';
import type { EditorTextFile } from '../models/editor-text-file.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { BLOCK, FENCE, type LandedPaste, type PastedMarkdown, SEPARATOR } from './markdown-paste.js';
import { closeUndoStep } from './undo-step.js';
import { undoState } from './y-keys.js';

/**
 * Markdown's actions, a chunk of its own (use-markdown.ts loads it the first
 * time a paste or an entry of More options needs it), so that none of it is
 * part of the editor's first load: pasted Markdown given its structure, and
 * a note copied, downloaded or shared as Markdown.
 */

/** Any line of a quote, its empty ones (`>`) included. */
const QUOTED = /^ {0,3}>/;
/** A thematic break: three `-`, `*` or `_`, spaced or not. */
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
/** What makes the line of text above it a heading: `===` or `---`. */
const UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** A line indented as code: four spaces or a tab. */
const INDENTED = /^(?: {4}|\t)/;
/** Code in a line, which Markdown reads as it is. */
const CODE = /`[^`\n]*`/g;
/**
 * What Markdown would take out of a line of text as it reads it: a
 * backslash before punctuation (`\_` in a path) or at the line's end, an
 * entity (`&amp;`), the angle brackets around an address (`<a@b.com>`), or
 * the whole line, as a link's definition (`[1]: https://…`). An address is
 * read up to its first `:` or `@`, and only then to its end, so that a long
 * line of them takes no longer to read than any other line.
 */
const LOST =
  /\\(?:[!-/:-@[-`{-~]|$)|&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);|<[^\s<>:@]*[:@][^\s<>]*>|^ {0,3}\[[^\]\n]+\]:/i;

/**
 * Whether Markdown reads pasted text that looks like it (looksLikeMarkdown)
 * as it looks, by a test line by line, in time in proportion to the text.
 *
 * It does unless Markdown would change what the person sees, beyond giving
 * it structure: run a line of text into the heading, list item, quote or
 * table row right above it (an email's reply under a quoted line, a
 * sentence after a list, a command under a shell's `#` comment), make a
 * heading of a line of text (a heading right under it, `===` or `---` under
 * it) or code (indented four spaces, under no list), take characters out of
 * a line (LOST), or make code of all that follows a fence never closed. Any
 * of these leaves the paste as it went in. What is in a fence is code, and
 * the test passes over it.
 */
export function readsAsItLooks(text: string): boolean {
  // The fence the lines are in, while they are in one.
  let fence = '';
  // What the line above was: '' blank, 'text', 'block' (a heading, a list
  // item, a quote), 'row' (a table's), 'other' (a fence's line, a rule).
  let above = '';
  const lines = text.split(/\r\n?|\n/);
  for (const [index, line] of lines.entries()) {
    const marker = FENCE.exec(line)?.[1];
    if (fence || marker) {
      fence = !fence ? (marker ?? '') : marker?.startsWith(fence) ? '' : fence;
      above = 'other';
      continue;
    }
    if (!line.trim()) {
      above = '';
      continue;
    }
    if (LOST.test(line.replace(CODE, ''))) {
      return false;
    }
    const indented = INDENTED.test(line);
    const block = BLOCK.exec(line);
    if (block || QUOTED.test(line)) {
      // A heading right under text, or a list item indented as code but under none.
      if ((above === 'text' && block?.[1]?.startsWith('#')) || (indented && above !== 'block')) {
        return false;
      }
      above = 'block';
    } else if (above === 'row' ? line.includes('|') : line.includes('|') && SEPARATOR.test(lines[index + 1] ?? '')) {
      above = 'row';
    } else if (
      (above === 'text' && UNDERLINE.test(line)) ||
      ((above === 'block' || above === 'row' || indented) && !RULE.test(line))
    ) {
      return false;
    } else {
      above = RULE.test(line) ? 'other' : 'text';
    }
  }

  return !fence;
}

/** Text with no whitespace: how what went in is held against the clipboard's text. */
const solid = (text: string) => text.replace(/\s+/g, '');

/**
 * Whether a range holds the clipboard's text, whitespace aside: ProseMirror
 * puts each line in a paragraph of its own, and drops the empty ones.
 */
const holds = (doc: ProseMirrorNode, from: number, to: number, text: string) =>
  solid(doc.textBetween(from, to, '\n')) === solid(text);

/**
 * Where a paste's text went in: between where the ends of the selection it
 * replaced went, through the transaction that pasted it and what plugins
 * appended to it (Tiptap's paste rules, which take `**` and `` ` `` out as
 * they mark text). Null when what it put there is not the clipboard's text
 * (holds): a paste a handler made something else of, which the structure
 * must not replace (Tiptap makes `1. ` lines a list, without their numbers).
 *
 * A code editor's paste is a block of code (Tiptap's code block makes one),
 * which goes beside the line when the caret was at its start or its end:
 * then the text is where the paste's first step put it. And the structure
 * takes that block's place whole.
 */
function landedRange(
  { transaction, appended }: LandedPaste,
  paste: PastedMarkdown,
): { from: number; to: number } | null {
  const { doc, mapping } = transaction;
  let from = mapping.map(paste.from, -1);
  let to = mapping.map(paste.to, 1);
  if (!holds(doc, from, to, paste.text)) {
    let first = true;
    mapping.maps[0]?.forEach((_start, _end, start, end) => {
      if (first) {
        from = mapping.slice(1).map(start, -1);
        to = mapping.slice(1).map(end, 1);
        first = false;
      }
    });
    if (!holds(doc, from, to, paste.text)) {
      return null;
    }
  }
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.spec.code && node.isTextblock && holds(doc, pos, pos + node.nodeSize, paste.text)) {
      from = pos;
      to = pos + node.nodeSize;
    }

    return !node.isTextblock;
  });
  for (const tr of appended) {
    from = tr.mapping.map(from, 1);
    to = tr.mapping.map(to, -1);
  }

  return from < to ? { from, to } : null;
}

/**
 * Where the pasted text is now, while that range holds exactly what the
 * paste put there: its range as it landed, moved by every change since
 * (followPaste's trackChanges), its ends keeping to its own content, so that
 * text typed right before or after it stays out, and held against the
 * document as the paste left it, not against the clipboard. Null once
 * anything inside it changed, typed or a collaborator's, which the
 * structure would otherwise wipe out: once either end's own character was
 * deleted, even if the same went back in its place (a collaborator's change
 * to its block, which y-tiptap writes by replacing all of it), and once
 * what lies between its ends is not what the paste put there.
 */
function pastedRange(
  doc: ProseMirrorNode,
  landed: LandedPaste,
  paste: PastedMarkdown,
): { from: number; to: number } | null {
  const range = landedRange(landed, paste);
  if (!range) {
    return null;
  }
  const start = landed.changes.moves.mapResult(range.from, 1);
  const end = landed.changes.moves.mapResult(range.to, -1);
  if (start.deleted || end.deleted) {
    return null;
  }
  // The document as the paste left it: the last of its transactions'.
  const pasted = (landed.appended.at(-1) ?? landed.transaction).doc;

  return doc.slice(start.pos, end.pos).content.eq(pasted.slice(range.from, range.to).content)
    ? { from: start.pos, to: end.pos }
    : null;
}

/**
 * The pasted range without the line break at either end. Text that starts
 * or ends with one went in plain with a paragraph break there, which
 * Markdown's reading drops, as a blank line is no content: given the whole
 * range, the structure would join the paragraphs that break parted, and
 * the words after the caret would end up in the last pasted line (a list
 * item, a heading). Within its lines, the range is left as it is.
 */
function withinLines(doc: ProseMirrorNode, range: { from: number; to: number }): { from: number; to: number } {
  // Where each textblock in the range starts and ends its content, in order.
  const blocks: { start: number; end: number }[] = [];
  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.isTextblock) {
      blocks.push({ start: pos + 1, end: pos + 1 + node.content.size });

      return false;
    }

    return true;
  });
  const [first, second] = blocks;
  const last = blocks.at(-1);
  const beforeLast = blocks.at(-2);
  const from = first && second && first.end === range.from ? second.start : range.from;
  const to = last && beforeLast && last.start === range.to ? beforeLast.end : range.to;

  return from < to ? { from, to } : range;
}

/** Whether a node is a table, as the editor's tables name their parts. */
const isTable = (node: ProseMirrorNode) => node.type.spec['tableRole'] === 'table';

/**
 * Whether the structure may take the place of the pasted lines from `from`.
 * Text alone, one paragraph (bold, a link, code in a line), fits wherever
 * the paste went. Blocks need lines of their own: the paste must start a
 * paragraph, or be the block of code a code editor's paste made, in a
 * parent that holds them there. Mid-line, at a line's end, or in a heading
 * or a title, a list's or a heading's marker would be lost, and nothing
 * gained. Nor does a table go in a table's cell, where the editor never
 * makes one (Insert offers none there): on a phone a table in a table is
 * all but impossible to edit.
 */
function fits(doc: ProseMirrorNode, from: number, content: Fragment): boolean {
  const $from = doc.resolve(from);
  let table = false;
  content.descendants((node) => {
    table ||= isTable(node);

    return !table;
  });
  for (let depth = $from.depth; table && depth > 0; depth -= 1) {
    if (isTable($from.node(depth))) {
      return false;
    }
  }
  if (content.childCount === 1 && content.firstChild?.type.name === 'paragraph') {
    return true;
  }
  const inLine = $from.parent.isTextblock;
  if (inLine && ($from.parentOffset > 0 || $from.parent.type.name !== 'paragraph')) {
    return false;
  }
  const depth = inLine ? $from.depth - 1 : $from.depth;
  const index = $from.index(depth);

  return $from.node(depth).canReplace(index, index + 1, content);
}

/**
 * Pasted text given Markdown's structure, in place of the plain text the
 * paste put in (`landed`, followed since): true once it is in; false if
 * Markdown would not read the text as it looks (readsAsItLooks), unless the
 * clipboard says it is Markdown (`declared`), or that text changed
 * meanwhile (pastedRange), or the structure does not fit where it went
 * (fits), or changes nothing (text a plain paste already gave its marks),
 * or the editor refused it.
 *
 * The text is read as untrusted, as a paste is: never into chips, so
 * `[Ann](user:42)` stays its text (a chip's label is whatever the Markdown
 * says, and a host may notify the people a document mentions), with links
 * and media through editor-core's checks, and at the schema the editor may
 * write now (`allowed`). Each line end in it stays a line break, as the
 * plain paste kept its lines apart (`breaks`). It goes in as a paste would
 * fit it at that place: open as far as it goes, short of a table or
 * anything else isolating, through the editor's own paste transforms (the
 * schema ceiling's lowering among them), in one transaction, in place of
 * the pasted lines (a line break at either end of the text stays as the
 * plain paste made it). That transaction is an undo step of its own, apart
 * from the paste just before it and from what is typed just after, so Undo
 * takes back the structure alone and leaves the text as pasted.
 */
export function convertPaste(
  editor: Editor,
  paste: PastedMarkdown,
  landed: LandedPaste,
  markdown: EditorMarkdown,
  allowed: number,
): boolean {
  if (!paste.declared && !readsAsItLooks(paste.text)) {
    return false;
  }
  const range = pastedRange(editor.state.doc, landed, paste);
  if (!range) {
    return false;
  }
  const json = markdown.markdownToDoc(paste.text, { chips: () => false, ceiling: allowed, breaks: true });
  let slice = Slice.maxOpen(Fragment.fromJSON(editor.schema, json.content ?? []), false);
  editor.view.someProp('transformPasted', (transform) => {
    slice = transform(slice, editor.view, false);
  });
  const { from, to } = withinLines(editor.state.doc, range);
  if (!fits(editor.state.doc, from, slice.content)) {
    return false;
  }
  const tr = editor.state.tr.replaceRange(from, to, slice);
  const before = editor.state.doc;
  if (tr.doc.eq(before)) {
    return false;
  }
  // The step under way ends before this one: Yjs's on a live note, and
  // ProseMirror's history, for which the transaction says so itself.
  undoState(editor.state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(editor.view.hasFocus() ? tr.scrollIntoView() : tr));
  closeUndoStep(editor);

  return editor.state.doc !== before;
}

/** The longest name a note's Markdown file takes, in characters, before its extension. */
const NAME_LENGTH = 60;
/**
 * What a file name keeps: letters with their marks, digits, spaces and a few
 * signs every system takes. The rest (`/`, `:`, `?`, `*`, quotes, control
 * characters, emoji) would be refused, or mean something else, somewhere.
 */
const NOT_IN_NAMES = /[^\p{L}\p{M}\p{N} ._,()'&+!-]+/gu;
/** Names a system keeps for its devices, with any extension: no file there may take one. */
const DEVICE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Text as a file name: only what every system takes, at most NAME_LENGTH characters; empty if nothing is left. */
function asFileName(text: string): string {
  const kept = text.normalize('NFC').replace(NOT_IN_NAMES, ' ').replace(/\s+/g, ' ').trim();
  // By characters, not UTF-16 units, so that none is cut in two. A name
  // that starts or ends with a dot or a space is hidden, or refused.
  const name = Array.from(kept)
    .slice(0, NAME_LENGTH)
    .join('')
    .replace(/^[\s.]+|[\s.]+$/g, '');

  return DEVICE.test(name.split('.')[0] ?? '') ? '' : name;
}

/** A textblock's text, a hard break as a new line and a chip as editor-core's chipAsText says it. */
function blockText(node: ProseMirrorNode): string {
  return node.textBetween(0, node.content.size, '\n', (leaf) =>
    leaf.type.name === 'hardBreak' ? '\n' : leaf.type.name === 'mention' ? chipAsText(leaf.attrs) : '',
  );
}

/**
 * The name of a note's Markdown file, without its extension: its first
 * heading, else its first line with text, as a file name (asFileName); else
 * `fallback`, the word for a note.
 */
export function noteFileName(doc: ProseMirrorNode, fallback: string): string {
  let heading = '';
  let line = '';
  doc.descendants((node) => {
    if (heading) {
      return false;
    }
    if (!node.isTextblock) {
      return true;
    }
    const text = blockText(node);
    if (node.type.name === 'heading') {
      heading = asFileName(text);
    } else if (!line) {
      line = text.split('\n').map(asFileName).find(Boolean) ?? '';
    }

    return false;
  });

  return heading || line || asFileName(fallback) || 'note';
}

/** Whether a failure is the person's own cancelling (an AbortError), which needs no word. */
function cancelled(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError';
}

/** What a call that may throw, rather than reject, promises: its throw as a rejection. */
function attempt(call: () => Promise<unknown>): Promise<unknown> {
  try {
    return Promise.resolve(call());
  } catch (error) {
    return Promise.reject(error);
  }
}

export interface NoteExport {
  editor: Editor;
  markdown: EditorMarkdown;
  /** How the note leaves: copied, downloaded (with a mouse) or shared (by touch). */
  how: 'copy' | 'download' | 'share';
  /** The host's (EditorHost.saveFile), which saves and shares in its stead; null without it. */
  saveFile: ((file: EditorTextFile) => Promise<void>) | null;
  translate: EditorTranslate;
  /** Says how it went, in the notice under the editor. */
  say: (text: string) => void;
}

/**
 * Says how a copy went: copied, or not, whatever the reason (refused, no
 * clipboard in this context). `writing` is the clipboard being written,
 * here or, for a Copy chosen before Markdown was in, inside its tap.
 */
export function sayCopied(writing: Promise<unknown>, t: EditorTranslate, say: (text: string) => void): void {
  void writing.then(
    () => say(t('rich-editor.markdown-copied', 'Copied as Markdown.')),
    () => say(t('rich-editor.markdown-copy-failed', "Couldn't copy as Markdown.")),
  );
}

/** A note as the Markdown it leaves in: each chip as a reader sees it. */
export function noteMarkdown(editor: Editor, markdown: EditorMarkdown): string {
  return markdown.docToMarkdown(editor.getJSON(), { chips: 'text' });
}

/**
 * A note as Markdown, copied, downloaded or shared, inside the tap that
 * chose it, as the clipboard and the share sheet ask in some browsers.
 *
 * The Markdown is for other apps, so each chip is written as a reader sees
 * it (`@Name`, a date's label), never as a link to `kind:id`, which means
 * nothing outside this one. Its file is named after the note (noteFileName),
 * with `.md`, as `text/markdown`.
 *
 * Copy writes the clipboard, and says so; where it cannot, it says that,
 * whatever the reason (refused, no clipboard in this context). Download and
 * Share go to the host's saveFile where it lends one; else a download is a
 * link's, and a share is the system's share sheet, with the file where it
 * takes one, else its text; where there is none, Copy stands in, with its
 * own word. A cancelled save or share says nothing; any other failure says
 * it failed.
 */
export function exportNote({ editor, markdown, how, saveFile, translate: t, say }: NoteExport): void {
  const text = noteMarkdown(editor, markdown);
  const copy = () =>
    sayCopied(
      attempt(() => navigator.clipboard.writeText(text)),
      t,
      say,
    );
  if (how === 'copy') {
    copy();

    return;
  }
  const title = noteFileName(editor.state.doc, t('rich-editor.markdown-file-name', 'note'));
  const file: EditorTextFile = { name: `${title}.md`, type: 'text/markdown', text };
  const failed =
    how === 'download'
      ? t('rich-editor.markdown-download-failed', "Couldn't download the Markdown file.")
      : t('rich-editor.markdown-share-failed', "Couldn't share the Markdown file.");
  const sent = (sending: Promise<unknown>) => {
    void sending.catch((error: unknown) => {
      if (!cancelled(error)) {
        say(failed);
      }
    });
  };
  if (saveFile) {
    sent(attempt(() => saveFile(file)));
  } else if (how === 'download') {
    download(editor.view.dom.ownerDocument, file, () => say(failed));
  } else {
    const data = shareData(file, title);
    if (data) {
      sent(attempt(() => navigator.share(data)));
    } else {
      copy();
    }
  }
}

/** How long a download's address lives: it is read as the download starts, which is not at once everywhere. */
const DOWNLOAD_URL_MS = 40_000;

/** A file downloaded as a link's would be, by the browser. Its address is let go however that goes. */
function download(page: Document, file: EditorTextFile, failed: () => void): void {
  let url = '';
  try {
    url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
    const link = page.createElement('a');
    link.href = url;
    link.download = file.name;
    link.hidden = true;
    page.body.append(link);
    link.click();
    link.remove();
  } catch {
    failed();
  } finally {
    if (url) {
      window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_MS);
    }
  }
}

/**
 * What the system's share sheet takes of a file: the file itself, where it
 * takes one of its type, else its text; null without a share sheet, or one
 * that takes neither.
 */
function shareData(file: EditorTextFile, title: string): ShareData | null {
  if (typeof navigator.share !== 'function') {
    return null;
  }
  const can = (data: ShareData) => typeof navigator.canShare !== 'function' || navigator.canShare(data);
  try {
    const files = [new File([file.text], file.name, { type: file.type })];
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files })) {
      return { files, title };
    }
  } catch {
    // No File here: its text, then.
  }
  const text: ShareData = { title, text: file.text };

  return can(text) ? text : null;
}
