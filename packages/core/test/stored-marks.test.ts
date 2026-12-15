// @vitest-environment jsdom
import { Editor, Extension, type Extensions } from '@tiptap/core';
import type { Mark } from '@tiptap/pm/model';
import { undo, ySyncPlugin, ySyncPluginKey, yUndoPlugin } from '@tiptap/y-tiptap';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import { createSchemaExtensions, PALETTE_COLORS } from '../src/index.js';

const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

/** An editor on `doc`'s zdoc fragment, bound as Tiptap's Collaboration binds it. */
function bound(doc: Y.Doc, extensions: Extensions): Editor {
  const sync = Extension.create({
    name: 'sync',
    addProseMirrorPlugins: () => [ySyncPlugin(doc.getXmlFragment('zdoc')), yUndoPlugin()],
  });
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [...extensions, sync],
  });
  editors.push(editor);
  return editor;
}

/**
 * Two editors on one shared document, each change sent to the other at once:
 * `mine` holds the caret, `theirs` is a collaborator.
 */
function pair(html: string, { keep = true } = {}) {
  const extensions = createSchemaExtensions({ undoRedo: false }).filter(
    (extension) => keep || extension.name !== 'keepStoredMarks',
  );
  const mineDoc = new Y.Doc();
  const theirDoc = new Y.Doc();
  const relay = (from: Y.Doc, to: Y.Doc) =>
    from.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== 'remote') {
        Y.applyUpdate(to, update, 'remote');
      }
    });
  relay(mineDoc, theirDoc);
  relay(theirDoc, mineDoc);

  const theirs = bound(theirDoc, extensions);
  theirs.commands.setContent(html);
  return { mine: bound(mineDoc, extensions), theirs };
}

/** The position just after the first `text` in the document. */
function after(editor: Editor, text: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    const at = node.isText ? (node.text ?? '').indexOf(text) : -1;
    if (found < 0 && at >= 0) {
      found = pos + at + text.length;
    }
  });
  if (found < 0) {
    throw new Error(`no "${text}" in the document`);
  }
  return found;
}

/** Types at the caret, as a key press does: with the marks set for it, else the caret's. */
function type(editor: Editor, text: string): void {
  editor.view.dispatch(editor.state.tr.insertText(text));
}

/** Types at `pos`, as a collaborator does in their own editor. */
function typeAt(editor: Editor, pos: number, text: string): void {
  editor.view.dispatch(editor.state.tr.insertText(text, pos));
}

const label = (mark: Mark) =>
  mark.type.name === 'textStyle' ? `color ${String(mark.attrs['color'])}` : mark.type.name;

/** Each run of text, with its marks: "text (bold)". */
function runs(editor: Editor): string[] {
  const found: string[] = [];
  editor.state.doc.descendants((node) => {
    if (!node.isText) {
      return;
    }
    const marks = node.marks.map(label).join(', ');
    found.push(marks ? `${node.text ?? ''} (${marks})` : (node.text ?? ''));
  });
  return found;
}

it("names y-tiptap's sync meta as KeepStoredMarks reads it", () => {
  expect((ySyncPluginKey as unknown as { key: string }).key).toBe('y-sync$');
});

describe('the marks set for the next character', () => {
  it('outlive a collaborator typing in another block: a Bold pressed with nothing selected', () => {
    const { mine, theirs } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    mine.commands.toggleBold();

    typeAt(theirs, after(theirs, 'Hai'), ' nữa');
    type(mine, ' hai');

    expect(runs(mine)).toEqual(['Một', ' hai (bold)', 'Hai nữa']);
  });

  it("outlive a collaborator's change: a link turned off at the caret, so the words typed after it stay out of the link", () => {
    const { mine, theirs } = pair('<p>Xem <a href="https://zira.app">zira</a></p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'zira'));
    // As an editor does once it sets a link: the link is inclusive, for autolink.
    mine.commands.unsetMark('link');

    typeAt(theirs, after(theirs, 'Hai'), ' nữa');
    // What a toolbar reads: the caret is past the link.
    expect(mine.isActive('link')).toBe(false);
    type(mine, ' nhé');

    expect(runs(mine)).toEqual(['Xem ', 'zira (link)', ' nhé', 'Hai nữa']);
  });

  it("were lost to a collaborator's change without it, and the words typed joined the link", () => {
    const { mine, theirs } = pair('<p>Xem <a href="https://zira.app">zira</a></p><p>Hai</p>', {
      keep: false,
    });
    mine.commands.setTextSelection(after(mine, 'zira'));
    mine.commands.unsetMark('link');

    typeAt(theirs, after(theirs, 'Hai'), ' nữa');
    expect(mine.isActive('link')).toBe(true);
    type(mine, ' nhé');

    expect(runs(mine)).toEqual(['Xem ', 'zira nhé (link)', 'Hai nữa']);
  });

  it("outlive a collaborator's change: a colour picked with nothing selected", () => {
    const red = PALETTE_COLORS.red.text;
    const { mine, theirs } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    mine.commands.setColor(red);

    typeAt(theirs, after(theirs, 'Hai'), ' nữa');
    type(mine, ' đỏ');

    expect(runs(mine)).toEqual(['Một', ` đỏ (color ${red})`, 'Hai nữa']);
  });

  it('outlive a collaborator typing in the same paragraph, which y-tiptap rewrites', () => {
    const { mine, theirs } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    mine.commands.toggleBold();

    typeAt(theirs, 1, 'Ừ, ');
    type(mine, ' hai');

    expect(runs(mine)).toEqual(['Ừ, Một', ' hai (bold)', 'Hai']);
  });

  it.each([
    [
      'deletes the block',
      (theirs: Editor) => theirs.commands.deleteRange({ from: 0, to: theirs.state.doc.child(0).nodeSize }),
    ],
    // y-tiptap moves the caret on when its block changes type.
    [
      'turns the block into a heading',
      (theirs: Editor) => theirs.chain().setTextSelection(2).setHeading({ level: 1 }).run(),
    ],
    ['turns the block into code', (theirs: Editor) => theirs.chain().setTextSelection(2).setCodeBlock().run()],
  ])('are dropped when a collaborator %s, taking the caret out of it', (_, change) => {
    const { mine, theirs } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    mine.commands.toggleBold();

    change(theirs);

    expect(mine.state.selection.$from.parent.textContent).toBe('Hai');
    expect(mine.state.storedMarks).toBeNull();
  });

  it('keep only what the block allows, should a change leave the caret in code', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: createSchemaExtensions(),
      content: '<p>Một</p><p>Hai</p>',
    });
    editors.push(editor);
    editor.commands.setTextSelection(after(editor, 'Một'));
    editor.commands.toggleBold();

    // A collaborator's change, as y-tiptap marks one.
    editor.chain().setCodeBlock().setMeta('y-sync$', { isChangeOrigin: true }).run();

    expect(editor.state.selection.$from.parent.type.name).toBe('codeBlock');
    expect(editor.state.storedMarks).toEqual([]);
  });

  it("are dropped by this editor's own change, as ProseMirror drops them", () => {
    const { mine } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    mine.commands.toggleBold();

    const end = after(mine, 'Hai');
    mine.view.dispatch(mine.state.tr.insert(end, mine.schema.text(' nữa')));

    expect(mine.state.selection.from).toBe(after(mine, 'Một'));
    expect(mine.state.storedMarks).toBeNull();
  });

  it("are dropped by this editor's own undo, which comes back through Yjs", () => {
    const { mine } = pair('<p>Một</p><p>Hai</p>');
    mine.commands.setTextSelection(after(mine, 'Một'));
    type(mine, ' hai');
    mine.commands.toggleBold();

    undo(mine.state);

    expect(mine.state.doc.textContent).toBe('MộtHai');
    expect(mine.state.selection.from).toBe(after(mine, 'Một'));
    expect(mine.state.storedMarks).toBeNull();
  });
});
