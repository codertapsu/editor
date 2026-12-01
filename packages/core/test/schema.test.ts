// @vitest-environment node
import { getSchema } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import {
  createSchemaExtensions,
  getEditorSchema,
  introducedIn,
  lowerDoc,
  requiredSchema,
  SCHEMA_VERSION,
} from '../src/index.js';

/** Schema 1 as released (editor-core 0.2.0): its node types and their attributes. */
const SCHEMA_1: Readonly<Record<string, readonly string[]>> = {
  paragraph: ['indent', 'textAlign'],
  blockquote: [],
  bulletList: [],
  codeBlock: ['language'],
  doc: [],
  hardBreak: [],
  heading: ['indent', 'level', 'textAlign'],
  horizontalRule: [],
  listItem: [],
  orderedList: ['start', 'type'],
  text: [],
  taskList: [],
  taskItem: ['checked'],
  table: [],
  tableRow: [],
  tableHeader: ['align', 'colspan', 'colwidth', 'rowspan'],
  tableCell: ['align', 'colspan', 'colwidth', 'rowspan'],
  details: ['open'],
  detailsSummary: [],
  detailsContent: [],
  callout: ['emoji', 'variant'],
  image: ['alt', 'fit', 'height', 'src', 'title', 'width'],
  video: ['height', 'poster', 'src', 'width'],
  file: ['format', 'name', 'size', 'src'],
  embed: ['height', 'provider', 'providerId', 'url', 'width'],
  mention: ['id', 'kind', 'label'],
};

/** Everything about a schema the Yjs binding depends on: names, attrs, content. */
function shape(schema: ReturnType<typeof getEditorSchema>) {
  return {
    nodes: Object.fromEntries(
      Object.entries(schema.nodes).map(([name, type]) => [
        name,
        {
          content: type.spec.content ?? '',
          group: type.spec.group ?? '',
          attrs: Object.keys(type.spec.attrs ?? {}).sort(),
        },
      ]),
    ),
    marks: Object.fromEntries(
      Object.entries(schema.marks).map(([name, type]) => [
        name,
        Object.keys(type.spec.attrs ?? {}).sort(),
      ]),
    ),
  };
}

describe('editor schema', () => {
  it('builds with no DOM, as it must on the server', () => {
    expect(typeof document).toBe('undefined');
    expect(getEditorSchema().topNodeType.name).toBe('doc');
  });

  it('carries the node and mark vocabulary', () => {
    const schema = getEditorSchema();

    expect(Object.keys(schema.nodes).sort()).toEqual(
      [
        'blockquote',
        'bulletList',
        'callout',
        'carousel',
        'codeBlock',
        'details',
        'detailsContent',
        'detailsSummary',
        'doc',
        'embed',
        'file',
        'hardBreak',
        'heading',
        'horizontalRule',
        'image',
        'listItem',
        'mention',
        'orderedList',
        'paragraph',
        'step',
        'stepTitle',
        'steps',
        'tab',
        'tabTitle',
        'table',
        'tableOfContents',
        'tableCell',
        'tableHeader',
        'tableRow',
        'tabs',
        'taskItem',
        'taskList',
        'text',
        'video',
      ].sort(),
    );
    expect(Object.keys(schema.marks).sort()).toEqual(
      ['bold', 'code', 'highlight', 'italic', 'link', 'strike', 'textStyle', 'underline'].sort(),
    );
  });

  it('fixes the attributes that shape stored content', () => {
    const { nodes, marks } = shape(getEditorSchema());

    expect(nodes['paragraph']?.attrs).toEqual(['indent', 'textAlign']);
    expect(nodes['heading']?.attrs).toEqual(['indent', 'level', 'textAlign']);
    expect(nodes['details']?.attrs).toEqual(['open']);
    expect(nodes['taskItem']?.content).toBe('paragraph block*');
    expect(marks['highlight']).toEqual(['color']);
    expect(marks['textStyle']).toEqual(['color']);
  });

  it('is identical whatever behaviour options an editor picks', () => {
    const baseline = shape(getEditorSchema());
    const marker = Extension.create({ name: 'noop' });
    const variant = getSchema(
      createSchemaExtensions({
        undoRedo: false,
        resizableTables: true,
        extend: { image: (image) => image.extend({ addKeyboardShortcuts: () => ({}) }) },
      }).concat(marker),
    );

    expect(shape(variant)).toEqual(baseline);
  });

  it('is at schema version 2', () => {
    expect(SCHEMA_VERSION).toBe(2);
  });

  it('keeps everything schema 1 had: nodes are only ever added', () => {
    const schema = getEditorSchema();
    for (const [name, attrs] of Object.entries(SCHEMA_1)) {
      expect(schema.nodes[name], name).toBeDefined();
      expect(Object.keys(schema.nodes[name]?.spec.attrs ?? {})).toEqual(
        expect.arrayContaining([...attrs]),
      );
    }
  });

  it('records everything newer than schema 1 in SCHEMA_ADDITIONS, or stamps would be wrong', () => {
    for (const [name, type] of Object.entries(getEditorSchema().nodes)) {
      const before = SCHEMA_1[name];
      if (!before) {
        expect(introducedIn(name), name).toBeGreaterThan(1);
        continue;
      }
      for (const attr of Object.keys(type.spec.attrs ?? {})) {
        if (!before.includes(attr)) {
          expect(introducedIn(name, attr), `${name}.${attr}`).toBeGreaterThan(1);
        }
      }
    }
  });
});

describe('requiredSchema and lowerDoc', () => {
  const v1 = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2, textAlign: 'center' },
        content: [{ type: 'text', text: 'Kế hoạch' }],
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', attrs: { colwidth: [120] }, content: [{ type: 'paragraph' }] },
            ],
          },
        ],
      },
    ],
  };

  it('stamps a document that uses nothing newer at schema 1', () => {
    expect(requiredSchema(v1)).toBe(1);
    expect(requiredSchema({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(1);
    expect(introducedIn('paragraph')).toBe(1);
    expect(introducedIn('image', 'src')).toBe(1);
  });

  it('gives a document back as it is when the target holds all of it', () => {
    const canonical = getEditorSchema().nodeFromJSON(v1).toJSON();
    expect(lowerDoc(v1, 1)).toEqual(canonical);
    expect(lowerDoc(v1, SCHEMA_VERSION)).toEqual(canonical);
  });
});
