import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

import type { TokenRange } from '@codertapsu/editor-render/code-highlighter';
import { codeLanguage } from '@codertapsu/editor-render';

type Highlighter = typeof import('@codertapsu/editor-render/code-highlighter');

// One highlighter for every editor on the page, loaded the first time a code
// block in a highlighted language is there. If it fails to load, code stays
// plain until the page is opened again.
let highlighter: Highlighter | null = null;
let loading: Promise<void> | null = null;

function loadHighlighter(): Promise<void> {
  // Named for webpack: a read view that imports the highlighter under the same name shares its chunk.
  loading ??= import(/* webpackChunkName: "code-highlighter" */ '@codertapsu/editor-render/code-highlighter').then(
    (module) => {
      highlighter = module;
    },
  );

  return loading;
}

/**
 * Longer code is plain in the editor (the read view draws up to 20,000
 * characters): ProseMirror walks every token of a block on each change to
 * it, and typing on a phone must stay well inside a frame.
 */
export const MAX_EDITOR_HIGHLIGHT = 3_000;

/** How long changes pause before the tokens are drawn again. */
export const REDRAW_DELAY = 200;

interface HighlightState {
  decorations: DecorationSet;
  /** Changed since the tokens were drawn: they only moved with the text. */
  stale: boolean;
}

const key = new PluginKey<HighlightState>('zreCodeHighlight');

/**
 * Tokens drawn again outside a transaction (the highlighter came in, a
 * composition ended), by the document they were drawn for. Highlighting
 * dispatches nothing: a transaction, even an empty one, runs every plugin's
 * appendTransaction, and Tiptap's trailing paragraph would then change a
 * document no one touched.
 */
const redrawn = new WeakMap<ProseMirrorNode, DecorationSet>();

const decorationsOf = (state: EditorState): DecorationSet | undefined =>
  redrawn.get(state.doc) ?? key.getState(state)?.decorations;
const isStale = (state: EditorState): boolean => !redrawn.has(state.doc) && Boolean(key.getState(state)?.stale);

/** Each code block's tokens, kept while the block is unchanged: a node never changes in place. */
const tokensOf = new WeakMap<ProseMirrorNode, readonly TokenRange[]>();

const grammarOf = (node: ProseMirrorNode): string | null =>
  node.type.name === 'codeBlock' && node.content.size <= MAX_EDITOR_HIGHLIGHT
    ? (codeLanguage(node.attrs['language'])?.grammar ?? null)
    : null;

/** Whether a code block in a highlighted language is in the document. */
function hasHighlightedCode(doc: ProseMirrorNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (found) {
      return false;
    }
    if (node.type.name === 'codeBlock') {
      found = grammarOf(node) !== null;

      return false;
    }

    return !node.isTextblock;
  });

  return found;
}

function decorate(doc: ProseMirrorNode): DecorationSet {
  const tokens = highlighter?.highlightRanges;
  if (!tokens) {
    return DecorationSet.empty;
  }
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') {
      // Only a container can hold a code block.
      return !node.isTextblock;
    }
    const grammar = grammarOf(node);
    if (grammar) {
      let ranges = tokensOf.get(node);
      if (!ranges) {
        ranges = tokens(grammar, node.textContent);
        tokensOf.set(node, ranges);
      }
      for (const { from, to, className } of ranges) {
        decorations.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: className }));
      }
    }

    return false;
  });

  return DecorationSet.create(doc, decorations);
}

/** Loads the highlighter once code needs it, and draws the tokens again once changes pause. */
class HighlightView {
  private timer = 0;
  private waiting = false;
  /** A redraw came due mid-composition: the composition's end brings it. */
  private pending = false;

  public constructor(private readonly view: EditorView) {
    view.dom.addEventListener('compositionend', this.onCompositionEnd);
    this.load(view.state.doc);
  }

  public update(view: EditorView, previous: EditorState): void {
    if (view.state.doc === previous.doc) {
      return;
    }
    this.load(view.state.doc);
    if (highlighter && isStale(view.state)) {
      this.schedule();
    }
  }

  public destroy(): void {
    this.view.dom.removeEventListener('compositionend', this.onCompositionEnd);
    window.clearTimeout(this.timer);
  }

  private load(doc: ProseMirrorNode): void {
    if (highlighter || this.waiting || !hasHighlightedCode(doc)) {
      return;
    }
    this.waiting = true;
    loadHighlighter().then(
      () => this.redraw(),
      () => undefined,
    );
  }

  private readonly onCompositionEnd = (): void => {
    if (this.pending || isStale(this.view.state)) {
      this.schedule();
    }
  };

  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.redraw(), REDRAW_DELAY);
  }

  private redraw(): void {
    if (this.view.isDestroyed) {
      return;
    }
    // Never around a word a keyboard is still composing: its end redraws.
    if (this.view.composing) {
      this.pending = true;

      return;
    }
    this.pending = false;
    const { state } = this.view;
    const drawn = decorationsOf(state);
    const next = decorate(state.doc);
    redrawn.set(state.doc, next);
    // The same state again: the view reads the decorations anew, and nothing
    // is dispatched. With no code to draw, there is nothing to read.
    if (next !== DecorationSet.empty || drawn !== DecorationSet.empty) {
      this.view.updateState(state);
    }
  }
}

/**
 * Code highlighting in the editor: decorations over each code block in a
 * language the editor highlights (CODE_LANGUAGES), so the schema and the
 * stored document are unchanged. Plain code and a language not listed there
 * are never highlighted, and nothing guesses a language.
 *
 * The highlighter (lowlight with those languages' grammars) is a lazy chunk, loaded
 * only once such a code block is in the document.
 *
 * Each change, typed or a collaborator's, only moves the tokens with the
 * text. They are drawn again once changes pause (REDRAW_DELAY), and only a
 * changed block is tokenized again. Never while a keyboard composes a word:
 * redrawing around it could break the composition, so its end redraws. A
 * block over MAX_EDITOR_HIGHLIGHT stays plain.
 */
export const CodeHighlight = Extension.create({
  name: 'zreCodeHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin<HighlightState>({
        key,
        state: {
          init: (_, state) => ({ decorations: decorate(state.doc), stale: false }),
          apply: (tr, value, previous) =>
            tr.docChanged
              ? { decorations: (redrawn.get(previous.doc) ?? value.decorations).map(tr.mapping, tr.doc), stale: true }
              : value,
        },
        props: {
          decorations: decorationsOf,
        },
        view: (view) => new HighlightView(view),
      }),
    ];
  },
});
