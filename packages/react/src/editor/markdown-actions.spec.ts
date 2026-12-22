import { createSchemaExtensions } from '@codertapsu/editor-core';
import { getSchema, type JSONContent } from '@tiptap/core';

import { noteFileName } from './markdown-actions.js';

const schema = getSchema(createSchemaExtensions());

const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...content: (string | JSONContent)[]): JSONContent => ({
  type: 'paragraph',
  content: content.map((each) => (typeof each === 'string' ? t(each) : each)),
});
const h = (level: number, ...content: (string | JSONContent)[]): JSONContent => ({
  ...p(...content),
  type: 'heading',
  attrs: { level },
});
const chip = (label: string): JSONContent => ({ type: 'mention', attrs: { kind: 'user', id: '42', label } });

/** The file name of a note made of these blocks, with the Vietnamese word for a note to fall back on. */
const nameOf = (...content: JSONContent[]) =>
  noteFileName(schema.nodeFromJSON({ type: 'doc', content: content.length > 0 ? content : [p()] }), 'ghi chú');

describe("a note's Markdown file name", () => {
  it('is its first heading', () => {
    expect(nameOf(h(1, 'Weekly plan'), p('Body'))).toBe('Weekly plan');
    expect(nameOf(p('An opening line'), h(2, 'Decisions'), h(1, 'Later'))).toBe('Decisions');
  });

  it('is its first line with text, without a heading', () => {
    expect(nameOf(p(), p('First words'), p('More'))).toBe('First words');
    expect(nameOf(p('Line one', { type: 'hardBreak' }, 'Line two'))).toBe('Line one');
  });

  it('names a chip as chipAsText says it, as it reads', () => {
    expect(nameOf(h(1, 'Plan for ', chip('Ann')))).toBe('Plan for Ann');
    expect(
      nameOf(
        h(1, { type: 'mention', attrs: { kind: 'task', id: 't-1', label: 'Fix the build' } }, ' by ', {
          type: 'mention',
          attrs: { kind: 'date', id: '2026-12-15', label: '' },
        }),
      ),
    ).toBe('Fix the build by 2026-12-15');
  });

  it('keeps only what a file name may hold everywhere', () => {
    expect(nameOf(h(1, 'Q1/Q2: plan? <draft> "v2" | a*b\\c'))).toBe('Q1 Q2 plan draft v2 a b c');
    expect(nameOf(h(1, '🚀 Launch\u0007 day'))).toBe('Launch day');
    expect(nameOf(h(1, '...hidden. '))).toBe('hidden');
    expect(nameOf(h(1, 'Kế hoạch tuần'.normalize('NFD')))).toBe('Kế hoạch tuần');
  });

  it('is at most 60 characters, never one cut in two', () => {
    const name = nameOf(h(1, 'Ước mơ '.repeat(20)));

    expect(Array.from(name)).toHaveLength(59);
    expect(name).toBe('Ước mơ '.repeat(20).slice(0, 59));
    // Letters of two UTF-16 units each, as in the "fancy" bold that some keyboards and sites write.
    const fancy = '𝐖𝐞𝐞𝐤𝐥𝐲 𝐩𝐥𝐚𝐧 ';
    expect(nameOf(h(1, fancy.repeat(6)))).toBe(fancy.repeat(5).trim());
  });

  it('is the word for a note when nothing else is left, or the name is one a system keeps for a device', () => {
    expect(nameOf()).toBe('ghi chú');
    expect(nameOf(h(1, '???'), p('   '))).toBe('ghi chú');
    expect(nameOf(h(1, 'CON'))).toBe('ghi chú');
    expect(nameOf(h(1, 'nul.txt'))).toBe('ghi chú');
    expect(nameOf(h(1, 'Console'))).toBe('Console');
  });
});
