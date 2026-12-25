import { createSchemaExtensions } from '@codertapsu/editor-core';
import { Editor, type JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { NodeSelection } from '@tiptap/pm/state';

import type { Block } from '../models/block.model.js';

import { blockAround, canGoElsewhere, type Gap, gapAt, gapsFor, moveTo, selectBlock } from './drag-blocks.js';

const p = (text = ''): JSONContent => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
const todo = (text: string, ...more: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked: false },
  content: [p(text), ...more],
});
const todos = (...content: JSONContent[]): JSONContent => ({ type: 'taskList', content });
const bullets = (...texts: string[]): JSONContent => ({
  type: 'bulletList',
  content: texts.map((text) => ({ type: 'listItem', content: [p(text)] })),
});
const callout = (...content: JSONContent[]): JSONContent => ({ type: 'callout', content });
const picture: JSONContent = { type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } };

describe('dragging blocks', () => {
  let editor: Editor;

  const create = (...content: JSONContent[]) => {
    editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: createSchemaExtensions(),
      content: { type: 'doc', content },
    });
  };
  afterEach(() => {
    editor?.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  /** The innermost block of that kind whose text starts so. */
  const find = (type: string, text = ''): Block => {
    let found: Block | null = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === type && node.textContent.startsWith(text)) {
        found = { node, pos };
      }
    });
    if (!found) {
      throw new Error(`no ${type} ${text}`);
    }

    return found;
  };
  /** The document in short: a list in brackets, an item in it by its words and what is nested; not the empty line kept at its end. */
  const short = (node: ProseMirrorNode = editor.state.doc): string => {
    const inner = () =>
      node.children
        .map((child) => short(child))
        .join(' ')
        .replace(node.type.name === 'doc' ? / _$/ : /$^/, '');
    if (node.isTextblock) {
      return node.textContent || '_';
    }

    return node.isAtom
      ? node.type.name
      : node.type.name === 'doc'
        ? inner()
        : /Item$/.test(node.type.name)
          ? `(${inner()})`
          : `${node.type.name}[${inner()}]`;
  };
  /** Moves a block to just before another, or to the end of what holds it. */
  const move = (block: Block, to: number) => {
    const tr = moveTo(editor.state, block, to);
    if (tr) {
      editor.view.dispatch(tr);
    }

    return tr !== null;
  };
  const after = ({ node, pos }: Block) => pos + node.nodeSize;

  describe('the block at a place', () => {
    it('is the list item there, however deep, else the whole block', () => {
      create(p('Một'), callout(p('Hai'), todos(todo('Ba', todos(todo('Bốn'))))), picture);
      const inside = ({ pos }: Block) => blockAround(editor.state.doc, { pos: pos + 1, inside: pos });

      expect(inside(find('paragraph', 'Một'))).toEqual(find('paragraph', 'Một'));
      expect(inside(find('paragraph', 'Hai'))).toEqual(find('callout'));
      expect(inside(find('paragraph', 'Ba'))).toEqual(find('taskItem', 'Ba'));
      expect(inside(find('paragraph', 'Bốn'))).toEqual(find('taskItem', 'Bốn'));
      // On the item itself, beside its words, and on a block with none.
      expect(inside(find('taskItem', 'Bốn'))).toEqual(find('taskItem', 'Bốn'));
      expect(inside(find('image'))).toEqual(find('image'));
      // Between two blocks: the one after.
      const { pos } = find('image');
      expect(blockAround(editor.state.doc, { pos, inside: -1 })).toEqual(find('image'));
      expect(blockAround(editor.state.doc, { pos: editor.state.doc.content.size, inside: -1 })).toBeNull();
    });
  });

  describe('where it can go', () => {
    /** Draws each textblock 20 px high, one under another, 10 px between top-level blocks, each list 20 px further in. */
    const draw = () => {
      const rects = new Map<Element, DOMRect>();
      let y = 100;
      const place = (node: ProseMirrorNode, pos: number, left: number): [number, number] => {
        const top = y;
        if (node.isTextblock || node.isAtom) {
          y += 20;
        } else {
          node.forEach((child, offset) =>
            place(child, pos + 1 + offset, left + (/List$/.test(node.type.name) ? 20 : 0)),
          );
        }
        const dom = editor.view.nodeDOM(pos);
        if (dom instanceof Element) {
          rects.set(dom, new DOMRect(left, top, 500 - left, y - top));
        }

        return [top, y];
      };
      editor.state.doc.forEach((node, offset) => {
        place(node, offset, 50);
        y += 10;
      });
      rects.set(editor.view.dom, new DOMRect(50, 100, 450, y - 100));
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return rects.get(this) ?? new DOMRect();
      });

      return rects;
    };
    /** Where it can go, beside where it is. */
    const heights = (block: Block) =>
      gapsFor(editor.view, block)
        .filter(({ own }) => !own)
        .map(({ pos, y, left }) => [pos, y, left]);

    it('is between any two top-level blocks, and at both ends, but not where it is', () => {
      create(p('Một'), p('Hai'), callout(p('Ba')), p('Bốn'));
      draw();
      const [hai, ba, bon] = [find('paragraph', 'Hai'), find('callout'), find('paragraph', 'Bốn')];

      // From the text's own corner: in the middle of the room between two.
      expect(heights(hai)).toEqual([
        [0, 0, 0],
        [bon.pos, 85, 0],
        [after(bon), 110, 0],
      ]);
      expect(heights(ba).map(([pos]) => pos)).toEqual([0, hai.pos, after(bon)]);
    });

    it('is any place in a list of its kind for an item, its own or another, and not in what it holds', () => {
      create(
        todos(todo('Một'), todo('Hai', todos(todo('Ba')))),
        p('Giữa'),
        bullets('Chấm'),
        callout(todos(todo('Bốn'))),
      );
      draw();
      const [mot, hai, ba, bon] = ['Một', 'Hai', 'Ba', 'Bốn'].map((text) => find('taskItem', text)) as [
        Block,
        Block,
        Block,
        Block,
      ];

      expect(heights(mot)).toEqual([
        [after(hai), 60, 20],
        [ba.pos, 40, 40],
        [after(ba), 60, 40],
        [bon.pos, expect.any(Number), 20],
        [after(bon), expect.any(Number), 20],
      ]);
      expect(heights(hai).map(([pos]) => pos)).toEqual([mot.pos, bon.pos, after(bon)]);
      expect(heights(find('listItem', 'Chấm'))).toEqual([]);
    });

    it('tells apart where it is already: right before it and right after it', () => {
      create(todos(todo('Một'), todo('Hai', todos(todo('Ba')))), p('Giữa'));
      draw();
      const own = (block: Block) =>
        gapsFor(editor.view, block)
          .filter((gap) => gap.own)
          .map(({ pos, y, left }) => [pos, y, left]);
      const [hai, ba, giua] = [find('taskItem', 'Hai'), find('taskItem', 'Ba'), find('paragraph', 'Giữa')];

      expect(own(hai)).toEqual([
        [hai.pos, 20, 20],
        [after(hai), 60, 20],
      ]);
      expect(own(ba)).toEqual([
        [ba.pos, 40, 40],
        [after(ba), 60, 40],
      ]);
      expect(own(giua).map(([pos]) => pos)).toEqual([giua.pos, after(giua)]);
    });

    it('is nowhere that does not show, in a closed section say', () => {
      create(p('Một'), p('Hai'), p('Ba'), p('Bốn'));
      const rects = draw();
      rects.set(editor.view.nodeDOM(find('paragraph', 'Ba').pos) as Element, new DOMRect());

      const bon = find('paragraph', 'Bốn');
      expect(heights(find('paragraph', 'Một')).map(([pos]) => pos)).toEqual([bon.pos, after(bon)]);
    });
  });

  describe('whether it can go anywhere', () => {
    it('is so beside another block, and for an item where a list of its kind has another place', () => {
      const can = (block: Block) => canGoElsewhere(editor.state.doc, block);
      create(p('Một'));
      expect(can(find('paragraph'))).toBe(false);
      editor.destroy();

      // One of its own list, and of the list in it.
      create(todos(todo('Một', todos(todo('Hai')))), bullets('Chấm'), p('Ba'));
      expect(['Một', 'Hai'].map((text) => can(find('taskItem', text)))).toEqual([false, true]);
      expect(can(find('listItem', 'Chấm'))).toBe(false);
      expect(can(find('paragraph', 'Ba'))).toBe(true);
      editor.destroy();

      // A second in its list, or a list further on, in a callout.
      create(todos(todo('Một'), todo('Hai')));
      expect(can(find('taskItem', 'Một'))).toBe(true);
      editor.destroy();
      create(todos(todo('Một')), callout(todos(todo('Hai'))));
      expect(can(find('taskItem', 'Một'))).toBe(true);
    });
  });

  describe('the place a pointer is at', () => {
    const gap = (pos: number, y: number, left = 0, own = false): Gap => ({ pos, y, left, right: 400, own });

    it('is the nearest by its height', () => {
      const gaps = [gap(0, 0), gap(1, 40), gap(2, 100)];

      expect([-50, 15, 25, 69, 71, 900].map((y) => gapAt(gaps, 10, y)?.pos)).toEqual([0, 0, 1, 1, 2, 2]);
      expect(gapAt([], 10, 10)).toBeNull();
    });

    it('is, where lists end together, the innermost the pointer is not left of', () => {
      const gaps = [gap(9, 60, 20), gap(8, 60, 40), gap(7, 62, 60)];

      expect([0, 20, 39, 45, 300].map((x) => gapAt(gaps, x, 61)?.pos)).toEqual([9, 9, 9, 8, 7]);
    });

    it('is none over the block itself, nor nearer to it than to the next place', () => {
      // A block from 40 to 60, one of 40 px on either side of it.
      const gaps = [gap(0, 0), gap(1, 40, 0, true), gap(2, 60, 0, true), gap(3, 100)];

      expect([19, 21, 39, 41, 59, 61, 79, 81].map((y) => gapAt(gaps, 10, y)?.pos)).toEqual([
        0,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        3,
      ]);
    });

    it('is, under the last item of a nested list, the end of the list around it for a pointer left of its own', () => {
      const gaps = [gap(1, 40, 40, true), gap(2, 60, 40, true), gap(3, 60, 20)];

      // Over the item it stays, wherever the pointer is.
      expect([10, 45].map((x) => gapAt(gaps, x, 59))).toEqual([null, null]);
      expect([10, 30, 45].map((x) => gapAt(gaps, x, 62)?.pos)).toEqual([3, 3, undefined]);
    });
  });

  describe('moving it', () => {
    it('takes a top-level block up, down and to either end', () => {
      create(p('Một'), p('Hai'), callout(p('Ba')), picture);
      expect(move(find('callout'), 0)).toBe(true);
      expect(short()).toBe('callout[Ba] Một Hai image');
      expect(move(find('callout'), after(find('image')))).toBe(true);
      expect(short()).toBe('Một Hai image callout[Ba]');
      expect(move(find('image'), find('paragraph', 'Hai').pos)).toBe(true);
      expect(short()).toBe('Một image Hai callout[Ba]');
      editor.state.doc.check();
    });

    it('takes an item with what is nested in it, within its list and into another', () => {
      create(todos(todo('Một'), todo('Hai', todos(todo('Ba')))), p('Giữa'), todos(todo('Bốn')));
      move(find('taskItem', 'Hai'), find('taskItem', 'Một').pos);
      expect(short()).toBe('taskList[(Hai taskList[(Ba)]) (Một)] Giữa taskList[(Bốn)]');
      move(find('taskItem', 'Hai'), after(find('taskItem', 'Bốn')));
      expect(short()).toBe('taskList[(Một)] Giữa taskList[(Bốn) (Hai taskList[(Ba)])]');
    });

    it('leaves no empty list behind, and an empty line where nothing else would hold its place', () => {
      create(todos(todo('Một')), todos(todo('Hai', todos(todo('Ba')))), callout(todos(todo('Bốn'))));
      move(find('taskItem', 'Một'), after(find('taskItem', 'Ba')));
      expect(short()).toBe('taskList[(Hai taskList[(Ba) (Một)])] callout[taskList[(Bốn)]]');
      move(find('taskItem', 'Bốn'), find('taskItem', 'Hai').pos);
      expect(short()).toBe('taskList[(Bốn) (Hai taskList[(Ba) (Một)])] callout[_]');
      editor.state.doc.check();
      // The one item of a nested list, out to the list around it.
      move(find('taskItem', 'Một'), find('taskItem', 'Bốn').pos);
      move(find('taskItem', 'Ba'), find('taskItem', 'Bốn').pos);
      expect(short()).toBe('taskList[(Một) (Ba) (Bốn) (Hai)] callout[_]');
    });

    it('goes nowhere it is already, nor into itself, nor where its kind may not be', () => {
      create(todos(todo('Một', todos(todo('Hai')))), bullets('Chấm'), p('Ba'));
      const [mot, hai, ba] = [find('taskItem', 'Một'), find('taskItem', 'Hai'), find('paragraph', 'Ba')];
      for (const [block, to] of [
        [mot, mot.pos],
        [mot, after(mot)],
        [mot, hai.pos],
        [mot, find('listItem', 'Chấm').pos],
        [ba, hai.pos],
      ] as const) {
        expect(moveTo(editor.state, block, to)).toBeNull();
      }
    });

    it('keeps the selection: with the block where it was in it, else where it is', () => {
      create(p('Một'), p('Hai ba'), p('Bốn'));
      const hai = find('paragraph', 'Hai');
      editor.commands.setTextSelection({ from: hai.pos + 2, to: hai.pos + 5 });
      move(hai, editor.state.doc.content.size);
      expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('ai ');
      expect(editor.state.selection.$from.parent.textContent).toBe('Hai ba');

      const bon = find('paragraph', 'Bốn');
      editor.commands.setTextSelection(bon.pos + 2);
      move(find('paragraph', 'Một'), editor.state.doc.content.size);
      expect([editor.state.selection.$from.parent.textContent, editor.state.selection.$from.parentOffset]).toEqual([
        'Bốn',
        1,
      ]);
      editor.destroy();

      create(p('Một'), picture);
      editor.commands.setNodeSelection(find('image').pos);
      move(find('image'), 0);
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      expect(editor.state.selection.from).toBe(0);
    });
  });

  describe('a press without a drag', () => {
    it('selects the block’s words, or the block that has none', () => {
      create(todos(todo('Một', todos(todo('Hai')))), p(), picture);
      const said = (block: Block) => {
        editor.view.dispatch(selectBlock(editor.state, block));
        const { from, to } = editor.state.selection;

        return editor.state.doc.textBetween(from, to, '|');
      };

      expect(said(find('taskItem', 'Hai'))).toBe('Hai');
      expect(said(find('taskItem', 'Một'))).toBe('Một|Hai');
      said(find('image'));
      expect(editor.state.selection).toBeInstanceOf(NodeSelection);
      // An empty line: the caret in it.
      const empty = blockAround(editor.state.doc, { pos: find('image').pos - 1, inside: find('image').pos - 2 })!;
      said(empty);
      expect([editor.state.selection.empty, editor.state.selection.$from.parent]).toEqual([true, empty.node]);
    });
  });
});
