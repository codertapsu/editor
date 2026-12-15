import type { AnyExtension, Editor, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorView, NodeView } from '@tiptap/pm/view';

import type { TocEntry } from '@codertapsu/editor-render';
import { tocEntries } from '@codertapsu/editor-render';
import type { ContentsWords } from '../models/contents-words.model.js';

import { documentHeadings, headingTarget } from './contents.js';
import { onLanguageChange } from './language.js';

/**
 * A table of contents in the editor: a view, not schema, wrapped around
 * editor-core's node through createSchemaExtensions' `extend`. It lists the
 * document's headings as the read view does (the same entries, markup and
 * numbering), live, and holds no state of its own: a collaborator's change
 * that redraws it loses nothing.
 */
export function withContentsView(extension: AnyExtension, words: () => ContentsWords): AnyExtension {
  return (extension as Node).extend({
    addNodeView() {
      return ({ node, view, editor }) => new ContentsView(node, view, editor, words);
    },
  });
}

/**
 * The node view (an atom: nothing in it is edited in place). It works its
 * entries out again when the document or the language changed, and touches
 * its DOM only when what it shows (the settings, its words, each heading's
 * level and text) is not what it shows already. It never changes the document:
 * an entry moves the caret to its heading and scrolls there, a selection
 * change. Its entries take no Tab stop, so Tab never wanders into it.
 */
class ContentsView implements NodeView {
  public readonly dom: HTMLElement;
  private node: ProseMirrorNode;
  private shown = '';
  private readonly stopLanguage: () => void;

  public constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly editor: Editor,
    private readonly words: () => ContentsWords,
  ) {
    this.node = node;
    this.dom = document.createElement('div');
    this.dom.className = 'zre-contents';
    this.dom.contentEditable = 'false';
    this.dom.addEventListener('click', this.onClick);
    editor.on('update', this.onUpdate);
    this.stopLanguage = onLanguageChange(view, this.onUpdate);
    this.render();
  }

  public update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.node = node;
    this.render();

    return true;
  }

  /** An entry, and a foldable list's title, are the view's own; anything else selects the contents. */
  public stopEvent(event: Event): boolean {
    return event.target instanceof Element && Boolean(event.target.closest('.zdoc-toc__entry, summary'));
  }

  public ignoreMutation(): boolean {
    return true;
  }

  public destroy(): void {
    this.editor.off('update', this.onUpdate);
    this.stopLanguage();
    this.dom.removeEventListener('click', this.onClick);
  }

  private readonly onUpdate = (): void => this.render();

  private render(): void {
    const headings = documentHeadings(this.view.state.doc);
    const words = this.words();
    const shown = JSON.stringify([this.node.attrs, words, headings.map(({ level, text }) => [level, text])]);
    if (shown === this.shown) {
      return;
    }
    this.shown = shown;
    const { title: stored, depth, numbered, collapsible } = this.node.attrs;
    const title = (typeof stored === 'string' && stored.trim()) || words.title;
    const entries = tocEntries(headings, depth);

    const nav = document.createElement('nav');
    nav.className = numbered === true ? 'zdoc-toc zdoc-toc--numbered' : 'zdoc-toc';
    nav.setAttribute('aria-label', title);
    const body = entries.length > 0 ? list(entries) : empty(words.empty);
    if (collapsible === true) {
      const details = document.createElement('details');
      details.className = 'zdoc-toc__details';
      details.open = true;
      const summary = document.createElement('summary');
      summary.className = 'zdoc-toc__title';
      summary.textContent = title;
      details.append(summary, body);
      nav.append(details);
    } else {
      const heading = document.createElement('p');
      heading.className = 'zdoc-toc__title';
      heading.textContent = title;
      nav.append(heading, body);
    }
    this.dom.replaceChildren(nav);
  }

  private readonly onClick = (event: MouseEvent): void => {
    const entry = event.target instanceof Element ? event.target.closest<HTMLElement>('.zdoc-toc__entry') : null;
    if (!entry || !this.dom.contains(entry)) {
      return;
    }
    event.preventDefault();
    const target = headingTarget(this.view.state.doc, Number(entry.dataset['heading']));
    if (target !== null) {
      this.editor.chain().focus().setTextSelection(target).scrollIntoView().run();
    }
  };
}

/** The entries as nested lists of buttons, each naming its heading's place among the headings. */
function list(entries: readonly TocEntry[]): HTMLElement {
  const ol = document.createElement('ol');
  ol.className = 'zdoc-toc__list';
  ol.setAttribute('role', 'list');
  for (const entry of entries) {
    const item = document.createElement('li');
    item.className = 'zdoc-toc__item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zdoc-toc__entry';
    button.tabIndex = -1;
    button.dataset['heading'] = String(entry.index);
    button.textContent = entry.text;
    item.append(button);
    if (entry.children.length > 0) {
      item.append(list(entry.children));
    }
    ol.append(item);
  }

  return ol;
}

/** What a table of contents with no headings yet says. */
function empty(text: string): HTMLElement {
  const note = document.createElement('p');
  note.className = 'zre-contents__empty';
  note.textContent = text;

  return note;
}
