// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import {
  hasZdoc,
  readYDoc,
  seedUpdate,
  seedYDoc,
  yooptaFromYDoc,
  zdocSchemaOf,
} from '../src/collab/index.js';
import { docMentionIds, getEditorSchema, yooptaToDoc } from '../src/index.js';
import { RICH, yoopta } from './fixtures.js';

// --- a legacy Y.Doc, as zira-client's Yoopta binding writes it -----------------

interface ElementSpec {
  type: string;
  id?: string;
  /** Written verbatim as the `props` attribute when a string. */
  props?: Record<string, unknown> | string;
  /** Text runs (with marks) and inline elements, in order. */
  text?: (string | { text: string; marks: Record<string, unknown> } | ElementSpec)[];
  children?: ElementSpec[];
}

function writeElement(spec: ElementSpec): Y.XmlElement {
  const element = new Y.XmlElement(spec.type);
  if (spec.id) element.setAttribute('id', spec.id);
  if (spec.props !== undefined) {
    element.setAttribute(
      'props',
      typeof spec.props === 'string' ? spec.props : JSON.stringify(spec.props),
    );
  }
  return element;
}

function fillElement(element: Y.XmlElement, spec: ElementSpec): void {
  if (spec.text) {
    const text = new Y.XmlText();
    element.insert(0, [text]);
    let offset = 0;
    for (const run of spec.text) {
      if (typeof run === 'string') {
        text.insert(offset, run);
        offset += run.length;
      } else if ('marks' in run) {
        text.insert(offset, run.text, run.marks);
        offset += run.text.length;
      } else {
        const inline = writeElement(run);
        text.insertEmbed(offset, inline);
        fillElement(inline, run);
        offset += 1;
      }
    }
    return;
  }
  for (const child of spec.children ?? []) {
    const childElement = writeElement(child);
    element.insert(element.length, [childElement]);
    fillElement(childElement, child);
  }
}

interface LegacyBlock {
  id: string;
  type?: string;
  depth?: number;
  align?: string;
  value?: ElementSpec[];
}

function legacyDoc(blocks: LegacyBlock[]): Y.Doc {
  const doc = new Y.Doc();
  const order = doc.getArray<string>('blockOrder');
  const metas = doc.getMap<Y.Map<unknown>>('blockMeta');
  const contents = doc.getMap<Y.XmlFragment>('blockContents');
  doc.transact(() => {
    for (const block of blocks) {
      order.push([block.id]);
      if (block.type) {
        const meta = new Y.Map<unknown>();
        metas.set(block.id, meta);
        meta.set('type', block.type);
        if (block.depth !== undefined) meta.set('depth', block.depth);
        if (block.align !== undefined) meta.set('align', block.align);
      }
      if (block.value) {
        const fragment = new Y.XmlFragment();
        contents.set(block.id, fragment);
        for (const spec of block.value) {
          const element = writeElement(spec);
          fragment.insert(fragment.length, [element]);
          fillElement(element, spec);
        }
      }
    }
  });
  return doc;
}

describe('yooptaFromYDoc', () => {
  const doc = legacyDoc([
    {
      id: 'p',
      type: 'Paragraph',
      align: 'center',
      value: [
        {
          type: 'paragraph',
          id: 'e1',
          text: [
            'Gửi ',
            {
              type: 'mention',
              id: 'm1',
              props: { id: 'u-1', name: 'An', type: 'user' },
              text: [''],
            },
            ' bản ',
            { text: 'nháp', marks: { bold: true } },
          ],
        },
      ],
    },
    {
      id: 't',
      type: 'TodoList',
      depth: 1,
      value: [{ type: 'todo-list', id: 'e2', props: { checked: true }, text: ['Xong'] }],
    },
    {
      id: 'i',
      type: 'Image',
      value: [
        {
          type: 'image',
          id: 'e3',
          // An upload sets props.id to the file name: it must not replace the element id.
          props: {
            id: 'photo.png',
            src: 'https://cdn.zira.app/i.png',
            sizes: { width: 10, height: 20 },
          },
          text: [''],
        },
      ],
    },
    { id: 'bad', type: 'Paragraph', value: [{ type: 'paragraph', props: '{oops', text: ['x'] }] },
    { id: 'bare' },
  ]);

  it('reads blocks in order with nested props, marks and inline elements', () => {
    expect(yooptaFromYDoc(doc)).toEqual({
      p: {
        id: 'p',
        type: 'Paragraph',
        meta: { order: 0, depth: 0, align: 'center' },
        value: [
          {
            type: 'paragraph',
            id: 'e1',
            children: [
              { text: 'Gửi ' },
              {
                type: 'mention',
                id: 'm1',
                props: { id: 'u-1', name: 'An', type: 'user' },
                children: [{ text: '' }],
              },
              { text: ' bản ' },
              { text: 'nháp', bold: true },
            ],
          },
        ],
      },
      t: {
        id: 't',
        type: 'TodoList',
        meta: { order: 1, depth: 1 },
        value: [
          { type: 'todo-list', id: 'e2', props: { checked: true }, children: [{ text: 'Xong' }] },
        ],
      },
      i: {
        id: 'i',
        type: 'Image',
        meta: { order: 2, depth: 0 },
        value: [
          {
            type: 'image',
            id: 'e3',
            props: {
              id: 'photo.png',
              src: 'https://cdn.zira.app/i.png',
              sizes: { width: 10, height: 20 },
            },
            children: [{ text: '' }],
          },
        ],
      },
      bad: {
        id: 'bad',
        type: 'Paragraph',
        meta: { order: 3, depth: 0 },
        value: [{ type: 'paragraph', children: [{ text: 'x' }] }],
      },
      bare: {
        id: 'bare',
        type: 'Paragraph',
        meta: { order: 4, depth: 0 },
        value: [{ type: 'paragraph', children: [{ text: '' }] }],
      },
    });
  });

  it('converts on to a document that keeps mentions and to-do state', () => {
    const { doc: converted } = yooptaToDoc(yooptaFromYDoc(doc));
    expect(docMentionIds(converted)).toEqual(['u-1']);
    expect(JSON.stringify(converted)).toContain('"checked":true');
  });

  it('is null for a doc without blocks', () => {
    expect(yooptaFromYDoc(new Y.Doc())).toBeNull();
  });
});

describe('the zdoc Y.Doc', () => {
  const { doc } = yooptaToDoc(yoopta(RICH));

  it('stamps the schema its content needs and reads back exactly what was seeded', () => {
    const ydoc = new Y.Doc();
    seedYDoc(ydoc, doc);
    expect(hasZdoc(ydoc)).toBe(true);
    // Nothing in it is newer than schema 1: a schema-1 client keeps editing it.
    expect(zdocSchemaOf(ydoc)).toBe(1);
    // Both sides in the schema's canonical JSON: every attribute compared.
    expect(readYDoc(ydoc)).toEqual({
      doc: getEditorSchema().nodeFromJSON(doc).toJSON(),
      schema: 1,
      repaired: false,
    });
  });

  it('refuses to seed a Y.Doc twice, which would duplicate the content', () => {
    const ydoc = new Y.Doc();
    seedYDoc(ydoc, doc);
    expect(() => seedYDoc(ydoc, doc)).toThrow(/already/);
  });

  it('repairs what the schema cannot build before seeding, instead of losing it', () => {
    const ydoc = new Y.Doc();
    seedYDoc(ydoc, {
      type: 'doc',
      content: [{ type: 'mystery', content: [{ type: 'text', text: 'kept' }] }],
    });
    expect(JSON.stringify(readYDoc(ydoc).doc)).toContain('kept');
  });

  it('reads an empty document, unstamped, from a fresh Y.Doc', () => {
    expect(readYDoc(new Y.Doc())).toEqual({
      doc: { type: 'doc', content: [{ type: 'paragraph' }] },
      schema: null,
      repaired: false,
    });
  });

  it('makes the same seed update from the same input, and applying it twice is harmless', () => {
    const first = seedUpdate(doc, 'note-1:abc');
    expect(Array.from(seedUpdate(doc, 'note-1:abc'))).toEqual(Array.from(first));
    expect(Array.from(seedUpdate(doc, 'note-1:xyz'))).not.toEqual(Array.from(first));

    // Two servers race to migrate, then their replicas sync: the content is there once.
    const a = new Y.Doc();
    const b = new Y.Doc();
    Y.applyUpdate(a, first);
    Y.applyUpdate(b, seedUpdate(doc, 'note-1:abc'));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(a, first);
    expect(readYDoc(a).doc).toEqual(readYDoc(b).doc);
    expect(a.getXmlFragment('zdoc').length).toBe(b.getXmlFragment('zdoc').length);
  });
});
