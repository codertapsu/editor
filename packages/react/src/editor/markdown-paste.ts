import { type Editor, type EditorEvents, Extension } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';

import { trackChanges, type TrackedChanges } from './track-changes.js';

/**
 * Pasted text that looks like Markdown, as it goes in plain: the clipboard's
 * text, and the selection it replaces.
 */
export interface PastedMarkdown {
  text: string;
  /**
   * Whether the clipboard says the text is Markdown: a code editor's, copied
   * from a Markdown file. Then it takes Markdown's structure whatever it
   * looks like, and whether Markdown reads it as it looks is not asked.
   */
  declared: boolean;
  from: number;
  to: number;
}

/**
 * How a paste went in (followPaste): the transaction that pasted it, what
 * plugins appended to it, and every change since, typed or a collaborator's.
 * Where the text is now, and whether it is still as pasted, is worked out
 * from these once Markdown's actions have loaded (markdown-actions.ts):
 * transactions are never changed, so nothing of that is needed sooner.
 */
export interface LandedPaste {
  transaction: Transaction;
  appended: readonly Transaction[];
  changes: TrackedChanges;
}

/** A paste followed from the moment it goes in, until its structure does (followPaste). */
export interface FollowedPaste {
  /** How the paste went in, with every change since; null if nothing went in. */
  landed: () => LandedPaste | null;
  stop: () => void;
}

/**
 * The longest paste, in characters, that may take Markdown's structure: a
 * longer one (a log, a data file) stays as pasted. The tests read the whole
 * of a paste up to this, and the structure, which follows it, goes in at
 * once, as a single change.
 */
const LONGEST = 100_000;
/** A fence's line: three backticks or tildes, or more. A fence closes on one of its own kind, as long or longer. */
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/**
 * A heading (`#` to `######`), a quote (`>`) or a list item (`- `, `* `,
 * `+ `, `1. `, and so a to-do, `- [ ] `), at any depth, each with a space
 * and something after its marker: what shows text to be Markdown. The first
 * group is a heading's or a quote's marker.
 */
export const BLOCK = /^ {0,3}(#{1,6}|>)[ \t]+\S|^[ \t]*(?:[-*+]|\d{1,3}\.)[ \t]+\S/;
/** A table's separator row (`| --- | :-: |`), which must follow a row with a pipe in it. */
export const SEPARATOR = /^ {0,3}\|?(?:[ \t]*:?-+:?[ \t]*\|)+(?:[ \t]*:?-+:?[ \t]*)?$/;
/**
 * Bold (`**x**`, never inside a word, as in `a**2`), a link (`[text](url)`)
 * or code (`` `x` ``), each on one line. Each tries from a mark only as far
 * as the next of its kind, so the test takes time in proportion to the
 * text, whatever is in it.
 */
const INLINE =
  /(?:^|[^\p{L}\p{N}*])\*\*[^*\s](?:[^*\n]*[^*\s])?\*\*(?![\p{L}\p{N}*])|\[[^[\]\n]+\]\([^()\s]+\)|`[^`\n]+`/mu;

/**
 * Whether pasted text looks like Markdown, by a cheap test over the whole
 * of it, as it is pasted: a heading, a list item or to-do, a quote, a
 * fence, a table's first two rows, or bold, a link or code in a line. Prose
 * that merely has an asterisk, a `#tag` or an address in it, a path, an
 * email, does not: nothing in them would take any structure, and Markdown
 * is not even loaded for them.
 *
 * Text that looks like Markdown may still not read as it looks, as an email
 * that quotes one line does: whether it does is asked once Markdown has
 * loaded (readsAsItLooks, in Markdown's chunk), as only the structure, which
 * waits for it anyway, needs the answer.
 */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.split(/\r\n?|\n/);

  return (
    INLINE.test(text) ||
    lines.some(
      (line, index) =>
        FENCE.test(line) || BLOCK.test(line) || (line.includes('|') && SEPARATOR.test(lines[index + 1] ?? '')),
    )
  );
}

/**
 * The language a code editor says the text it copied is in: `mode` in the
 * JSON it puts beside the text as `vscode-editor-data` (`"markdown"` for a
 * Markdown file); anything else when it says none, or says it badly.
 */
function codeEditorMode(json: string): unknown {
  try {
    const data: unknown = JSON.parse(json);

    return typeof data === 'object' && data !== null && 'mode' in data ? data.mode : null;
  } catch {
    return null;
  }
}

/**
 * The text of a paste that may take Markdown's structure, else null: at
 * most LONGEST characters, read as a paste, not as plain text, and either
 * the clipboard's plain text with no HTML beside it that looks like
 * Markdown, or a code editor's copied from a Markdown file, whatever it
 * looks like (`declared`).
 *
 * `read` is what ProseMirror said as it read the clipboard: null where it
 * read the HTML, as it does whenever there is any, unless the paste is
 * plain; else whether it read the text plain, as Mod-Shift-V asks, and as a
 * code block takes every paste. So one test keeps all three as they are: a
 * web page's or another editor's paste, a plain one, and one into code.
 *
 * A code editor puts HTML beside its text too, which only colours it, and
 * says what language the text is in (`vscode-editor-data`). Tiptap's code
 * block takes such a paste as a block of code in that language, and only
 * one from a Markdown file goes on to take Markdown's structure: the
 * comments, lists and backticks of any other language's code are not
 * Markdown, and stay its code.
 */
function markdownOf(
  event: ClipboardEvent,
  read: { plain: boolean } | null,
): Pick<PastedMarkdown, 'text' | 'declared'> | null {
  const data = event.clipboardData;
  const text = data?.getData('text/plain') ?? '';
  if (!data || !text || text.length > LONGEST || read?.plain) {
    return null;
  }
  const codeEditor = data.getData('vscode-editor-data');
  if (codeEditor) {
    return codeEditorMode(codeEditor) === 'markdown' ? { text, declared: true } : null;
  }

  return read && looksLikeMarkdown(text) ? { text, declared: false } : null;
}

/**
 * Follows a paste from the moment it goes in (MarkdownPaste's `pasted` is
 * called just before): it keeps the transaction that pastes it, and follows
 * every change after it (trackChanges), until its structure goes in or it
 * is given up. That is the first transaction after the paste handlers: the
 * paste's own, or what a handler after this one made of it instead (Tiptap
 * takes a numbered list its own way), which the structure then leaves be,
 * as it holds something other than the clipboard's text (convertPaste). A
 * live note's carets are drawn in transactions of their own, later, on a
 * timer. This is all of it that must run as the paste goes in; the rest
 * waits for Markdown's actions to load.
 */
export function followPaste(editor: Editor): FollowedPaste {
  let landed: LandedPaste | null = null;
  const catchPaste = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    editor.off('transaction', catchPaste);
    landed = { transaction, appended: appendedTransactions, changes: trackChanges(editor) };
  };
  const stop = () => {
    editor.off('transaction', catchPaste);
    landed?.changes.stop();
  };
  editor.on('transaction', catchPaste);
  // ProseMirror pastes as soon as the paste handlers have let it: by now it has, or it never will.
  queueMicrotask(() => {
    if (!landed) {
      stop();
    }
  });

  return { landed: () => landed, stop };
}

export interface MarkdownPasteOptions {
  /** Whether pasted text may take Markdown's structure now: only where the host lends Markdown. */
  enabled: () => boolean;
  /** Text that looks like Markdown is about to go in plain: what it is, and where. */
  pasted: (paste: PastedMarkdown) => void;
}

/**
 * Tells the editor of pasted text that looks like Markdown, which it then
 * gives its structure once the host's Markdown has loaded (use-markdown.ts).
 * The paste itself goes in as it always has: nothing here stops it or
 * changes it. It works on every surface, as a paste is writing, not a tool.
 * Whether a paste is plain (Mod-Shift-V) is what ProseMirror says as it
 * reads the clipboard, never a key held down.
 */
export const MarkdownPaste = Extension.create<MarkdownPasteOptions>({
  name: 'zraMarkdownPaste',

  addOptions() {
    return { enabled: () => false, pasted: () => undefined };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    // How ProseMirror read the clipboard as text, for the paste under way:
    // null until it does, and for a paste it reads as HTML.
    let read: { plain: boolean } | null = null;

    return [
      new Plugin({
        key: new PluginKey('zraMarkdownPaste'),
        props: {
          handleDOMEvents: {
            // Each paste starts afresh, whatever became of the last one: a
            // handler before this one may have taken it once ProseMirror
            // read it (Tiptap's link takes an address pasted over words).
            paste: () => {
              read = null;

              return false;
            },
          },
          transformPastedText: (text, plain) => {
            read = { plain };

            return text;
          },
          handlePaste: (view, event) => {
            if (options.enabled()) {
              const markdown = markdownOf(event, read);
              if (markdown) {
                const { from, to } = view.state.selection;
                options.pasted({ ...markdown, from, to });
              }
            }

            return false;
          },
        },
      }),
    ];
  },
});
