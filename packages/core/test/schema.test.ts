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
        'table',
        'tableCell',
        'tableHeader',
        'tableRow',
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

  it('starts at schema version 1', () => {
    expect(SCHEMA_VERSION).toBe(1);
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
