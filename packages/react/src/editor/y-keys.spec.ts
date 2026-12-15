import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor } from '@tiptap/core';
import { Collaboration, isChangeOrigin } from '@tiptap/extension-collaboration';
import type { Transaction } from '@tiptap/pm/state';
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';

import { yKeyDrift } from './collaboration.js';

import {
  describeKeyDrift,
  isLocalEdit,
  isSyncChange,
  pluginKeyName,
  syncMeta,
  syncState,
  undoState,
  Y_SYNC,
  Y_UNDO,
} from './y-keys.js';

// The editor reads y-tiptap's state and metas by their keys' names, so the
// comment and description editors need no y-tiptap. These pin the names to
// y-tiptap's own keys: an update that renames them fails here.
describe('y-keys', () => {
  let editors: Editor[] = [];

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
  });

  // As a live note's editor is built: Yjs owns undo.
  // `onTransaction` sees every transaction, the ones made as it is built too.
  function liveEditor(doc: Y.Doc, onTransaction?: (props: { transaction: Transaction }) => void): Editor {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        ...createSchemaExtensions({ undoRedo: false }),
        Collaboration.configure({ document: doc, field: 'zdoc' }),
      ],
      ...(onTransaction ? { onTransaction } : {}),
    });
    editors.push(editor);

    return editor;
  }

  it('names the keys y-tiptap makes, and the run-time check finds them so', () => {
    expect(pluginKeyName(ySyncPluginKey)).toBe(Y_SYNC);
    expect(pluginKeyName(yUndoPluginKey)).toBe(Y_UNDO);
    expect(yKeyDrift).toBeNull();
  });

  it('says what the keys are when they are not the ones read', () => {
    expect(describeKeyDrift(Y_SYNC, Y_UNDO)).toBeNull();
    expect(describeKeyDrift('y-sync$1', 'y-undo$1')).toBe(
      "y-tiptap's plugin keys are y-sync$1 and y-undo$1, not y-sync$ and y-undo$",
    );
  });

  it("reads a live note's sync and undo states as y-tiptap's keys do", () => {
    const editor = liveEditor(new Y.Doc());

    expect(syncState(editor.state)).toBeDefined();
    expect(syncState(editor.state)).toBe(ySyncPluginKey.getState(editor.state));
    expect(undoState(editor.state)?.undoManager).toBeInstanceOf(Y.UndoManager);
    expect(undoState(editor.state)).toBe(yUndoPluginKey.getState(editor.state));
  });

  it('reads nothing on an editor that is not live', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions: createSchemaExtensions() });
    editors.push(editor);

    expect(syncState(editor.state)).toBeUndefined();
    expect(undoState(editor.state)).toBeUndefined();
  });

  it('tells a change from the shared document as extension-collaboration does', () => {
    const relay = {};
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    for (const [from, to] of [
      [docA, docB],
      [docB, docA],
    ] as const) {
      from.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== relay) {
          Y.applyUpdate(to, update, relay);
        }
      });
    }
    const a = liveEditor(docA);
    const b = liveEditor(docB);
    const seen: Transaction[] = [];
    b.on('transaction', ({ transaction }) => seen.push(transaction));

    // Another person's typing, then this person's, then their undo (Yjs's).
    a.commands.insertContent('Xin chào');
    b.commands.insertContent('!');
    expect(b.commands.undo()).toBe(true);

    for (const tr of seen) {
      expect(isSyncChange(tr)).toBe(isChangeOrigin(tr));
      expect(syncMeta(tr)).toBe(tr.getMeta(ySyncPluginKey));
    }
    expect(seen.filter((tr) => tr.docChanged && isSyncChange(tr)).length).toBeGreaterThanOrEqual(2);
    expect(seen.some((tr) => tr.docChanged && !isSyncChange(tr))).toBe(true);
    expect(seen.some((tr) => syncMeta(tr)?.isUndoRedoOperation)).toBe(true);
  });

  it("counts this person's edits, undo and redo among them, and never another's change or the note drawn from the room", async () => {
    const relay = {};
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    for (const [from, to] of [
      [docA, docB],
      [docB, docA],
    ] as const) {
      from.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== relay) {
          Y.applyUpdate(to, update, relay);
        }
      });
    }
    const a = liveEditor(docA);
    a.commands.insertContent('Xin chào');
    // This person opens the note after that: y-tiptap draws it from the room.
    const changes: [string, boolean][] = [];
    let step = 'drawn';
    const b = liveEditor(docB, ({ transaction }) => {
      if (transaction.docChanged) {
        changes.push([step, isLocalEdit(transaction)]);
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(b.getText()).toBe('Xin chào');

    step = 'typed';
    b.commands.insertContent('!');
    step = 'undone';
    expect(b.commands.undo()).toBe(true);
    step = 'redone';
    expect(b.commands.redo()).toBe(true);
    step = 'theirs';
    a.commands.insertContent(' bạn');
    step = 'caret';
    b.commands.setTextSelection(1);

    expect(changes).toEqual([
      ['drawn', false],
      ['typed', true],
      ['undone', true],
      ['redone', true],
      ['theirs', false],
    ]);
  });
});
