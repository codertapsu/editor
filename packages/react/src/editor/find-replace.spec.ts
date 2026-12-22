import * as Y from 'yjs';

import { createSchemaExtensions } from '@codertapsu/editor-core';
import { seedYDoc } from '@codertapsu/editor-core/collab';
import { Editor, type JSONContent } from '@tiptap/core';
import { Collaboration } from '@tiptap/extension-collaboration';
import { DecorationSet } from '@tiptap/pm/view';

import { withDetailsToggle } from './details-view.js';
import { Find } from './find.js';
import { replaceAll, replaceCurrent } from './find-replace.js';
import { createFindSession, type FindSession } from './find-session.js';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({ type: 'text', text: value, marks });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const section = (open: boolean, title: string, ...body: JSONContent[]): JSONContent => ({
  type: 'details',
  attrs: { open },
  content: [
    { type: 'detailsSummary', content: [text(title)] },
    { type: 'detailsContent', content: body },
  ],
});
const bold = [{ type: 'bold' }];
const link = [{ type: 'link', attrs: { href: 'https://example.com' } }];

describe('replace', () => {
  let editor: Editor;
  let session: FindSession;
  let stop: () => void;

  beforeAll(() => {
    // ProseMirror measures the caret; jsdom computes no layout.
    const rects = Object.assign([], { item: () => null }) as unknown as DOMRectList;
    Range.prototype.getClientRects = () => rects;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    stop?.();
    editor?.destroy();
    document.body.replaceChildren();
  });

  const details = { details: withDetailsToggle, words: () => ({ show: 'Show', hide: 'Hide' }) };
  const schema = (options: { undoRedo?: false } = {}) =>
    createSchemaExtensions({
      ...options,
      extend: { details: (extension) => details.details(extension, details.words) },
    });
  /** A find bar's search for `value` in `editor`, from the start. */
  const search = (value: string) => {
    session = createFindSession(editor, () => ({ top: 0, bottom: 800 }));
    stop = session.subscribe(() => undefined);
    session.search({ text: value, matchCase: false, matchAccents: false });
  };
  /** A note with its history, and a find bar's search for `value` in it. */
  const create = (value: string, ...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...schema(), Find],
      content: { type: 'doc', content },
    });
    search(value);
  };
  /** The same on a live note, as its editor is built: Yjs keeps the undo steps. */
  const createLive = (value: string, ...content: JSONContent[]) => {
    const ydoc = new Y.Doc();
    seedYDoc(ydoc, { type: 'doc', content });
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: [...schema({ undoRedo: false }), Collaboration.configure({ document: ydoc, field: 'zdoc' }), Find],
    });
    search(value);
  };
  const lines = () => editor.getText({ blockSeparator: '|' });
  /** Each run of text in the first paragraph, with its marks. */
  const runs = () =>
    (editor.getJSON() as JSONContent).content?.[0]?.content?.map((node) => [
      node.text,
      (node.marks ?? []).map((mark) => mark.type),
    ]);

  it('keeps the marks of the first character it replaces, whatever comes after, and no others', () => {
    create('việt nam', p(text('Việt', bold), text(' Nam và '), text('việt nam', link)));
    // Italic about to be typed at the caret: not the replacement's to take.
    editor.commands.setMark('italic');

    expect(replaceCurrent(editor, session, 'VN')).toBe(true);
    expect(runs()).toEqual([
      ['VN', ['bold']],
      [' và ', []],
      ['việt nam', ['link']],
    ]);
    // On to the next match: the link, to its very end, keeps it.
    expect(session.get()).toMatchObject({ count: 1, current: 0 });
    replaceCurrent(editor, session, 'Việt Nam');
    expect(runs()).toEqual([
      ['VN', ['bold']],
      [' và ', []],
      ['Việt Nam', ['link']],
    ]);
  });

  it('goes on from the end of what it put in, never into it', () => {
    create('a', p(text('a b a')));

    replaceCurrent(editor, session, 'aa');
    expect(editor.getText()).toBe('aa b a');
    expect(session.current()).toEqual({ from: 6, to: 7 });
    replaceCurrent(editor, session, 'aa');
    expect(editor.getText()).toBe('aa b aa');
  });

  it('replaces every match in one change, which one Undo takes back, and not the typing before it', () => {
    create('hai', p(text('một hai')), p(text('hai ba hai')));
    // Typed just after the last match a moment before, where Replace all
    // starts: ProseMirror's history would take both as one step.
    editor.commands.insertContentAt(20, 'X');

    expect(replaceAll(editor, session, '2')).toBe(3);
    expect(editor.getText({ blockSeparator: '|' })).toBe('một 2|2 ba 2X');
    // Said at once: nothing is left to find.
    expect(session.get()).toMatchObject({ count: 0, current: -1 });

    editor.commands.undo();
    expect(editor.getText({ blockSeparator: '|' })).toBe('một hai|hai ba haiX');
    editor.commands.undo();
    expect(editor.getText({ blockSeparator: '|' })).toBe('một hai|hai ba hai');
  });

  it('replaces the matches where they are now while a keyboard composes a word in the text', () => {
    create('hai', p(text('hai ba hai bốn hai')));
    vi.spyOn(editor.view, 'composing', 'get').mockReturnValue(true);
    // Typed at the start, mid-word, a moment before: no search has run since.
    editor.commands.insertContentAt(1, 'x');

    expect(replaceCurrent(editor, session, '2')).toBe(true);
    expect(editor.getText()).toBe('x2 ba hai bốn hai');
    // On to the next match, where it is now.
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('hai');
    expect(from).toBe(7);
    expect(replaceAll(editor, session, '2')).toBe(2);
    expect(editor.getText()).toBe('x2 ba 2 bốn 2');
  });

  it('shows a match it never showed before replacing it, and replaces it on the next press', () => {
    create('hai', p(text('Mở đầu')), section(false, 'Mục', p(text('một hai'))), p(text('hai')));
    // From the caret, the first match is in the closed section: found, but never shown.
    expect(session.get()).toMatchObject({ count: 2, current: 0 });

    expect(replaceCurrent(editor, session, '2')).toBe(false);
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('hai');
    const inSection = () => editor.state.doc.child(1).lastChild?.textContent;
    expect(inSection()).toBe('một hai');

    expect(replaceCurrent(editor, session, '2')).toBe(true);
    expect(inSection()).toBe('một 2');
    expect(editor.state.doc.lastChild?.textContent).toBe('hai');
  });

  it('opens a section to show the next match as no step of Undo, which takes back the replacement first', () => {
    create('hai', p(text('một hai')), section(false, 'Mục', p(text('hai ba'))));

    expect(replaceCurrent(editor, session, '2')).toBe(true);
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
    editor.commands.undo();
    expect(editor.state.doc.child(0).textContent).toBe('một hai');
    expect(editor.state.doc.child(1).attrs['open']).toBe(true);
  });

  describe('on a live note, where Yjs keeps the undo steps', () => {
    it('replaces every match as an undo step of its own, apart from the typing just before and after it', () => {
      createLive('hai', p(text('một hai')), p(text('hai ba')));
      // Typed a moment before and after: Yjs's undo manager would take them as one step with it.
      editor.commands.insertContentAt(1, 'X');
      expect(replaceAll(editor, session, '2')).toBe(2);
      editor.commands.insertContentAt(1, 'Y');
      expect(lines()).toBe('YXmột 2|2 ba');

      editor.commands.undo();
      expect(lines()).toBe('Xmột 2|2 ba');
      editor.commands.undo();
      expect(lines()).toBe('Xmột hai|hai ba');
      editor.commands.undo();
      expect(lines()).toBe('một hai|hai ba');
    });

    it('opens a section to show the next match as no step of Undo', () => {
      createLive('hai', p(text('một hai')), section(false, 'Mục', p(text('hai ba'))));

      expect(replaceCurrent(editor, session, '2')).toBe(true);
      expect(editor.state.doc.child(1).attrs['open']).toBe(true);
      editor.commands.undo();
      expect(editor.state.doc.child(0).textContent).toBe('một hai');
      expect(editor.state.doc.child(1).attrs['open']).toBe(true);
    });
  });

  it('takes the highlights away before replacing every match, so its change moves none of them', () => {
    create('hai', p(text('một hai')), p(text('hai ba hai')));
    expect(editor.view.dom.querySelectorAll('.zre-find-match')).toHaveLength(3);
    // Each set of highlights moved through a change: the find bar's are the only ones here.
    const mapped = vi.spyOn(DecorationSet.prototype, 'map');

    expect(replaceAll(editor, session, '2')).toBe(3);
    expect((mapped.mock.contexts as DecorationSet[]).filter((set) => set.find().length > 0)).toEqual([]);
  });

  it('takes a match away when the replacement is empty', () => {
    create('hai ', p(text('một hai ba')));

    replaceAll(editor, session, '');
    expect(editor.getText()).toBe('một ba');
  });

  it('replaces nothing while the editor takes no edits, and still finds', () => {
    create('hai', p(text('một hai')));
    editor.setEditable(false);

    expect(replaceCurrent(editor, session, 'x')).toBe(false);
    expect(replaceAll(editor, session, 'x')).toBe(0);
    expect(editor.getText()).toBe('một hai');
    expect(session.get()).toMatchObject({ count: 1, current: 0 });
  });
});
