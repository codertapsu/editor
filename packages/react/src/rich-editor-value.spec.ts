import { createEnvelope, docToText, SCHEMA_VERSION } from '@codertapsu/editor-core';
import { SCHEMA_2_SAMPLES } from '@testing/schema-2-samples';
import type { JSONContent } from '@tiptap/core';

import {
  editorMentionIds,
  editorPlainText,
  isBlankDoc,
  isRestorable,
  readEditorContent,
  readEditorValue,
  writeEditorValue,
} from './rich-editor-value.js';

const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const mention = (id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { id, label, kind: 'user' },
});

describe('rich editor value', () => {
  it('reads Yoopta HTML through its JSON blob, as the Yoopta editor stored it', () => {
    // Yoopta's serializer embeds the blocks as an array.
    const blocks = {
      blocks: [
        {
          id: 'b1',
          type: 'Paragraph',
          meta: { order: 0, depth: 0 },
          value: [{ id: 'e1', type: 'paragraph', children: [{ text: 'Xin chào' }] }],
        },
      ],
    };
    const stored =
      `<body id="yoopta-clipboard" data-yoopta-json="${JSON.stringify(blocks).replace(/"/g, '&quot;')}">` +
      '<p>stale copy</p></body>';

    expect(editorPlainText(readEditorValue(stored))).toBe('Xin chào');
  });

  it('reads plain text, one paragraph per line', () => {
    expect(editorPlainText(readEditorValue('Một\nHai'))).toBe('Một\nHai');
  });

  it('writes HTML that reads back as the same document', () => {
    const original = doc(
      paragraph(text('Xin '), { type: 'text', text: 'chào', marks: [{ type: 'bold' }] }),
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('Một'))] }] },
      paragraph(mention('u1', 'An'), text(' ơi')),
    );

    const html = writeEditorValue(original, 1);
    expect(html).toContain('data-zdoc-schema');
    expect(writeEditorValue(readEditorValue(html), 1)).toBe(html);
    expect(editorMentionIds(readEditorValue(html))).toEqual(['u1']);
  });

  it('saves at the ceiling: every schema-2 feature lowered while only schema 1 is allowed, kept at 2', () => {
    for (const { name, doc: sample, text: words } of SCHEMA_2_SAMPLES) {
      // A line of words too, so no sample is blank.
      const written = { ...sample, content: [...(sample.content ?? []), paragraph(text('Ghi chú'))] };

      const lowered = writeEditorValue(written, 1);
      expect({ name, stamp: /data-zdoc-schema="(\d+)"/.exec(lowered)?.[1] }).toEqual({ name, stamp: '1' });
      expect({ name, words: !words || docToText(readEditorValue(lowered)).includes(words) }).toEqual({
        name,
        words: true,
      });
      expect({ name, stamp: /data-zdoc-schema="(\d+)"/.exec(writeEditorValue(written, 2))?.[1] }).toEqual({
        name,
        stamp: '2',
      });
    }
  });

  it('stores an emptied composer as an empty string', () => {
    expect(writeEditorValue(doc(paragraph()), 1)).toBe('');
    expect(writeEditorValue(doc(paragraph(text('   \n'))), 1)).toBe('');
    expect(writeEditorValue(readEditorValue(''), 1)).toBe('');
  });

  it('counts a lone @mention or image as content', () => {
    expect(isBlankDoc(doc(paragraph(mention('u1', 'An'))))).toBe(false);
    expect(isBlankDoc(doc({ type: 'image', attrs: { src: 'https://cdn.example.com/a.png' } }))).toBe(false);
    expect(isBlankDoc(doc(paragraph(text(' ')), { type: 'horizontalRule' }))).toBe(true);
  });

  it('reads the schema a stored value says it was saved for, and whether this build knows it', () => {
    const words = doc(paragraph(text('Ghi chú')));

    expect(readEditorContent(createEnvelope(words, 2))).toMatchObject({ doc: words, schema: 2, newer: false });
    expect(readEditorContent(createEnvelope(words, SCHEMA_VERSION + 1))).toMatchObject({
      doc: words,
      schema: SCHEMA_VERSION + 1,
      newer: true,
    });
    expect(readEditorContent(writeEditorValue(words, 1))).toMatchObject({ schema: 1, newer: false });
    expect(readEditorContent('<p>Ghi chú</p>')).toMatchObject({ schema: null, newer: false });
  });

  it("restores a version only at or under the schema the editor may write, and never one newer than this build's", () => {
    expect(isRestorable({ schema: null, newer: false }, 1)).toBe(true);
    expect(isRestorable({ schema: 1, newer: false }, 1)).toBe(true);
    expect(isRestorable({ schema: 2, newer: false }, 2)).toBe(true);
    expect(isRestorable({ schema: 2, newer: false }, 1)).toBe(false);
    expect(isRestorable({ schema: SCHEMA_VERSION + 1, newer: true }, SCHEMA_VERSION + 1)).toBe(false);
  });

  it('lists mention ids in order, once each', () => {
    const value = doc(paragraph(mention('u2', 'Bình'), text(' và '), mention('u1', 'An'), mention('u2', 'Bình')));
    expect(editorMentionIds(value)).toEqual(['u2', 'u1']);
  });
});
