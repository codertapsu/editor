import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';

import { placeholders } from './placeholders.js';
import { TabsView } from './tabs.js';

/**
 * A collaborator writes in a tabs block of a live note while this person's
 * caret sits in an untitled tab's title in it. The placeholders once named
 * that tab from the editor's document before the change: the new position
 * pointed past its end and the change threw, so this editor never showed it,
 * and its next transaction (a caret move would do) wrote its stale document
 * back over the shared one: the collaborator's text was gone for everyone.
 * Two editors on two Y.Docs, joined as the server joins its clients, with
 * the editor's own placeholders and tabs' view.
 */

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const TABS: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'tabs',
      content: ['Một', ''].map((title) => ({
        type: 'tab',
        content: [{ type: 'tabTitle', content: title ? [text(title)] : [] }, { type: 'paragraph' }],
      })),
    },
    { type: 'paragraph', content: [text('Sau')] },
  ],
};
// Long enough to move the untitled tab's title past the old document's end.
const WRITTEN = 'Một đoạn văn dài mà người khác vừa gõ vào thẻ đầu.';

/** Two Y.Docs joined as the server joins its clients; held, an update waits for deliver(). */
function join(a: Y.Doc, b: Y.Doc): { hold: () => void; deliver: () => unknown } {
  const relay = {};
  const waiting: [Y.Doc, Uint8Array][] = [];
  let held = false;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    from.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === relay) {
        return;
      }
      if (held) {
        waiting.push([to, update]);
      } else {
        Y.applyUpdate(to, update, relay);
      }
    });
  }

  return {
    hold: () => {
      held = true;
    },
    // As a provider applies a message: what applying it threw, if anything.
    deliver: () => {
      held = false;
      try {
        waiting.splice(0).forEach(([to, update]) => Y.applyUpdate(to, update, relay));

        return null;
      } catch (error) {
        return error;
      }
    },
  };
}

describe("a collaborator's edit in tabs, this person's caret in an untitled tab's title (live note)", () => {
  let editors: Editor[] = [];

  beforeAll(() => {
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    editors.forEach((editor) => editor.destroy());
    editors = [];
  });

  const editorOn = (ydoc: Y.Doc) =>
    new Editor({
      element: document.createElement('div'),
      extensions: [
        // As a live note's editors are built: Yjs owns undo.
        ...createSchemaExtensions({ undoRedo: false }),
        TabsView,
        Collaboration.configure({ document: ydoc, field: 'zdoc' }),
        placeholders(() => ({ stepTitle: 'Step title', detailsTitle: 'Section title', empty: 'Write' })),
      ],
    });

  /** Where the `index`-th node named `name` starts. */
  const nth = (editor: Editor, name: string, index: number) => {
    let found = -1;
    let left = index;
    editor.state.doc.descendants((node, pos) => {
      if (found < 0 && node.type.name === name && left-- === 0) {
        found = pos;
      }
    });

    return found;
  };

  it("shows the edit, and keeps it for both after this person's caret moves and they type", () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const relay = join(docA, docB);
    seedYDoc(docA, TABS);
    const a = editorOn(docA);
    const b = editorOn(docB);
    editors = [a, b];
    // A: the caret in the second tab's title, which is empty.
    a.commands.setTextSelection(nth(a, 'tabTitle', 1) + 1);
    expect(a.state.selection.$from.parent.type.name).toBe('tabTitle');

    // B writes in the first tab's text; A gets it as from the server.
    relay.hold();
    b.commands.insertContentAt(nth(b, 'paragraph', 0) + 1, WRITTEN);
    const failure = relay.deliver();
    // A's caret moves to the first title's start, then A types.
    a.commands.setTextSelection(nth(a, 'tabTitle', 0) + 1);
    a.commands.insertContent('!');

    const has = (value: string) => value.includes(WRITTEN);
    expect({
      failure,
      editors: [has(a.state.doc.textContent), has(b.state.doc.textContent)],
      shared: [has(docA.getXmlFragment('zdoc').toString()), has(docB.getXmlFragment('zdoc').toString())],
    }).toEqual({ failure: null, editors: [true, true], shared: [true, true] });
    expect(a.state.doc.firstChild?.textContent).toBe(`!Một${WRITTEN}`);
  });
});
