// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createEnvelope, detectFormat, isZdocEnvelope } from '../src/index.js';

const doc = { type: 'doc', content: [{ type: 'paragraph' }] };

describe('envelope', () => {
  it('wraps a document with its envelope version and the schema its content needs', () => {
    expect(createEnvelope(doc)).toEqual({ format: 'zdoc', v: 1, schema: 1, doc });
    expect(createEnvelope(doc, 7).schema).toBe(7);
    expect(isZdocEnvelope(createEnvelope(doc))).toBe(true);
  });

  it('rejects look-alikes', () => {
    expect(isZdocEnvelope({ format: 'zdoc', v: 1, schema: 1, doc: { type: 'paragraph' } })).toBe(
      false,
    );
    expect(isZdocEnvelope({ format: 'other', v: 1, schema: 1, doc })).toBe(false);
    expect(isZdocEnvelope(null)).toBe(false);
  });
});

describe('detectFormat', () => {
  it.each([
    ['null', null, 'empty'],
    ['undefined', undefined, 'empty'],
    ['an empty string', '   ', 'empty'],
    ['the notes.content default', {}, 'empty'],
    ['an envelope', createEnvelope(doc), 'zdoc'],
    ['a bare ProseMirror doc', doc, 'pm'],
    [
      'a Yoopta value',
      { b1: { id: 'b1', type: 'Paragraph', value: [], meta: { order: 0, depth: 0 } } },
      'yoopta',
    ],
    ['Yoopta HTML', '<body id="yoopta-clipboard" data-yoopta-json="{}"><p>x</p></body>', 'html'],
    ['plain markup', '<p>Hello</p>', 'html'],
    ['a quick-create draft', 'Call the supplier tomorrow', 'text'],
    ['text that merely starts with <', '< 5 items left', 'text'],
    ['a stray array', [1, 2], 'unknown'],
    ['an object of non-blocks', { a: 1 }, 'unknown'],
  ])('%s → %s', (_label, value, format) => {
    expect(detectFormat(value)).toBe(format);
  });
});
