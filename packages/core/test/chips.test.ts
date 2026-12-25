// @vitest-environment node
import type { JSONContent } from '@tiptap/core';
import { describe, expect, it } from 'vitest';

import {
  chipAsText,
  createEnvelope,
  docMentionIds,
  docMentions,
  docTodos,
  docToText,
  getEditorSchema,
  isReferenceKind,
  REFERENCE_KINDS,
  toValidDoc,
} from '../src/index.js';

const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });
const t = (text: string): JSONContent => ({ type: 'text', text });
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
const chip = (kind: string | null, id: unknown, label?: unknown): JSONContent => ({
  type: 'mention',
  attrs: { id, label, kind },
});
const hardBreak: JSONContent = { type: 'hardBreak' };
const todo = (checked: unknown, ...content: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content,
});
const todoList = (...items: JSONContent[]): JSONContent => ({ type: 'taskList', content: items });
const bullets = (...lines: JSONContent[]): JSONContent => ({
  type: 'bulletList',
  content: lines.map((line) => ({ type: 'listItem', content: [line] })),
});

/** The three shapes a stored document comes in: its JSON, an envelope, a ProseMirror node. */
const shapes = (value: JSONContent) => [value, createEnvelope(value), getEditorSchema().nodeFromJSON(value)];

describe('chipAsText', () => {
  it('says a person, or a chip with no kind, as "@" and the name', () => {
    expect(chipAsText({ kind: 'user', id: 'u-1', label: 'Ann' })).toBe('@Ann');
    expect(chipAsText({ id: 'u-1', label: 'Ann' })).toBe('@Ann');
    expect(chipAsText({ kind: null, id: 'u-1', label: 'Ann' })).toBe('@Ann');
  });

  it('says a task, a note and what else an app has for a chip to link as its title alone', () => {
    expect(REFERENCE_KINDS).toEqual(['task', 'note', 'event', 'project', 'drawing']);
    for (const kind of REFERENCE_KINDS) {
      expect(chipAsText({ kind, id: 'x-1', label: 'Fix the build' })).toBe('Fix the build');
      expect(chipAsText({ kind, id: 'x-1' })).toBe('x-1');
    }
    // A kind comes from the document: a word an object has of its own is none of them.
    expect(['user', 'date', 'team', 'constructor', '', null, 7].filter(isReferenceKind)).toEqual([]);
  });

  it('says a day as its label, else the day itself', () => {
    expect(chipAsText({ kind: 'date', id: '2026-12-15', label: '15 Dec' })).toBe('15 Dec');
    expect(chipAsText({ kind: 'date', id: '2026-12-15', label: '' })).toBe('2026-12-15');
    expect(chipAsText({ kind: 'date', id: '2026-12-15' })).toBe('2026-12-15');
  });

  it('says a kind of the app\'s own as "@" and its label, as it is drawn', () => {
    expect(chipAsText({ kind: 'team', id: 'g-1', label: 'Design' })).toBe('@Design');
  });

  it('says the id where there is no label: "@" and the id for a person or a kind of its own', () => {
    expect(chipAsText({ kind: 'user', id: 'u-1', label: '' })).toBe('@u-1');
    expect(chipAsText({ id: 'u-1' })).toBe('@u-1');
    expect(chipAsText({ kind: 'team', id: 'g-1', label: '   ' })).toBe('@g-1');
    expect(chipAsText({ kind: 'task', id: 't-1', label: '' })).toBe('t-1');
    expect(chipAsText({ kind: 'note', id: 'n-1' })).toBe('n-1');
  });

  it('says nothing for a day with no label whose id is no day, nor for a chip with neither', () => {
    expect(chipAsText({ kind: 'date', id: '2027-02-29', label: '' })).toBe('');
    expect(chipAsText({ kind: 'date', id: 'tomorrow' })).toBe('');
    expect(chipAsText({ kind: 'user', id: '', label: '' })).toBe('');
    expect(chipAsText({ kind: 'task' })).toBe('');
    expect(chipAsText(null)).toBe('');
    expect(chipAsText(undefined)).toBe('');
  });

  it("runs a label's whitespace together and trims it, and reads only strings", () => {
    expect(chipAsText({ kind: 'user', id: 'u-1', label: '  Ann\n  Lee ' })).toBe('@Ann Lee');
    expect(chipAsText({ kind: 'task', id: 42, label: 7 })).toBe('');
  });
});

describe('docMentions', () => {
  const value = doc(
    p(
      t('Hỏi '),
      chip('user', 'u-1', 'An'),
      t(' về '),
      chip('page', 'p-1', 'Kế hoạch'),
      t(' trước '),
      chip('date', '2026-12-25', 'Thứ 6, 25/12'),
    ),
    bullets(p(chip('user', 'u-2', 'Bình'), chip('user', 'u-1', 'An again'), chip('date', '2026-12-25', 'Fri 25 Dec'))),
    todoList(todo(false, p(chip('page', 'p-1', 'Kế hoạch'), chip('date', '2027-01-04', 'Mon 4 Jan 2027')))),
  );

  it('lists every chip once by kind and id, first occurrence first', () => {
    for (const input of shapes(value)) {
      expect(docMentions(input)).toEqual([
        { kind: 'user', id: 'u-1', label: 'An' },
        { kind: 'page', id: 'p-1', label: 'Kế hoạch' },
        { kind: 'date', id: '2026-12-25', label: 'Thứ 6, 25/12' },
        { kind: 'user', id: 'u-2', label: 'Bình' },
        { kind: 'date', id: '2027-01-04', label: 'Mon 4 Jan 2027' },
      ]);
    }
  });

  it('tells chips of different kinds with the same id apart', () => {
    expect(docMentions(doc(p(chip('user', 'x', 'A person'), chip('page', 'x', 'A page'))))).toEqual([
      { kind: 'user', id: 'x', label: 'A person' },
      { kind: 'page', id: 'x', label: 'A page' },
    ]);
  });

  it('skips a chip with no id, and a date chip whose id is no day', () => {
    expect(
      docMentions(
        doc(
          p(chip('user', '', 'Empty'), chip('user', 7, 'Number'), chip('user', null, 'None')),
          p(chip('date', '2026-02-30', 'Bad day'), chip('date', 'tomorrow', 'Tomorrow'), chip('date', '2026-12-25')),
        ),
      ),
    ).toEqual([{ kind: 'date', id: '2026-12-25', label: '' }]);
  });

  it('gives a chip with no label an empty one, and one with no kind a person’s', () => {
    expect(
      docMentions(doc(p(chip('page', 'p-1'), chip(null, 'u-1', 'An'), { type: 'mention', attrs: { id: 'u-2' } }))),
    ).toEqual([
      { kind: 'page', id: 'p-1', label: '' },
      { kind: 'user', id: 'u-1', label: 'An' },
      { kind: 'user', id: 'u-2', label: '' },
    ]);
  });

  it('reads the document as it renders: a chip in code is gone', () => {
    expect(
      docMentions(doc({ type: 'codeBlock', content: [chip('user', 'in-code', 'X')] }, p(chip('user', 'u-1', 'An')))),
    ).toEqual([{ kind: 'user', id: 'u-1', label: 'An' }]);
  });

  it('leaves docMentionIds as it was: the people alone', () => {
    for (const input of shapes(value)) {
      expect(docMentionIds(input)).toEqual(['u-1', 'u-2']);
    }
  });
});

describe('docTodos', () => {
  it('reads each item from its own line: not what is nested under it, nor the blocks after it', () => {
    const value = doc(
      todoList(
        todo(
          false,
          p(
            t('Gọi '),
            chip('user', 'u-1', 'An'),
            t(' trước '),
            chip('date', '2026-12-25', 'Thứ 6, 25/12'),
            hardBreak,
            t('rồi gửi báo cáo'),
          ),
          bullets(p(t('Chi tiết '), chip('user', 'u-2', 'Bình'), chip('date', '2026-12-26', 'Thứ 7, 26/12'))),
          p(t('Ghi chú '), chip('page', 'p-1', 'Kế hoạch')),
        ),
      ),
    );

    for (const input of shapes(value)) {
      expect(docTodos(input)).toEqual([
        {
          text: 'Gọi @An trước Thứ 6, 25/12\nrồi gửi báo cáo',
          checked: false,
          dates: ['2026-12-25'],
          mentions: [{ kind: 'user', id: 'u-1', label: 'An' }],
        },
      ]);
    }
  });

  it('lists nested items as entries of their own, in document order', () => {
    const value = doc(
      todoList(
        todo(
          true,
          p(t('Parent '), chip('user', 'u-1', 'An')),
          todoList(
            todo(false, p(t('First child '), chip('date', '2026-12-22'))),
            todo(true, p(t('Second child')), todoList(todo(false, p(t('Grandchild '), chip('user', 'u-2', 'Bình'))))),
          ),
        ),
        todo(false, p(t('Sibling'))),
      ),
    );

    expect(docTodos(value)).toEqual([
      { text: 'Parent @An', checked: true, dates: [], mentions: [{ kind: 'user', id: 'u-1', label: 'An' }] },
      { text: 'First child 2026-12-22', checked: false, dates: ['2026-12-22'], mentions: [] },
      { text: 'Second child', checked: true, dates: [], mentions: [] },
      { text: 'Grandchild @Bình', checked: false, dates: [], mentions: [{ kind: 'user', id: 'u-2', label: 'Bình' }] },
      { text: 'Sibling', checked: false, dates: [], mentions: [] },
    ]);
  });

  it('finds items wherever they sit: a table cell, a callout, a quote, a section, a tab, a step', () => {
    const inside = (text: string) => todoList(todo(false, p(t(text))));
    const value = doc(
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              { type: 'tableCell', content: [p(t('cell'))] },
              { type: 'tableCell', content: [inside('in a table cell')] },
            ],
          },
        ],
      },
      { type: 'callout', content: [inside('in a callout')] },
      { type: 'blockquote', content: [inside('in a quote')] },
      {
        type: 'details',
        content: [
          { type: 'detailsSummary', content: [t('Section')] },
          { type: 'detailsContent', content: [inside('in a section')] },
        ],
      },
      {
        type: 'tabs',
        content: [{ type: 'tab', content: [{ type: 'tabTitle', content: [t('Tab')] }, inside('in a tab')] }],
      },
      {
        type: 'steps',
        content: [{ type: 'step', content: [{ type: 'stepTitle', content: [t('Step')] }, inside('in a step')] }],
      },
    );

    // Each item where it is stored, not where a repair moved it.
    expect(toValidDoc(value).repaired).toBe(false);
    expect(docTodos(value).map(({ text }) => text)).toEqual([
      'in a table cell',
      'in a callout',
      'in a quote',
      'in a section',
      'in a tab',
      'in a step',
    ]);
  });

  it('keeps each date and chip once, in order, and drops a date chip whose id is no day', () => {
    const value = doc(
      todoList(
        todo(
          false,
          p(
            chip('date', '2026-12-25', 'Thứ 6'),
            chip('user', 'u-1', 'An'),
            chip('date', '2026-02-30', 'Bad day'),
            chip('date', 'tomorrow', 'Tomorrow'),
            chip('date', '2026-12-24', 'Thứ 5'),
            chip('user', 'u-1', 'An again'),
            chip('date', '2026-12-25', 'Again'),
            chip('page', 'p-1', 'Kế hoạch'),
            chip('user', '', 'No id'),
          ),
        ),
      ),
    );

    expect(docTodos(value)).toEqual([
      {
        text: 'Thứ 6@AnBad dayTomorrowThứ 5@An againAgain@Kế hoạch@No id',
        checked: false,
        dates: ['2026-12-25', '2026-12-24'],
        mentions: [
          { kind: 'user', id: 'u-1', label: 'An' },
          { kind: 'page', id: 'p-1', label: 'Kế hoạch' },
        ],
      },
    ]);
  });

  it('reads an empty line as empty text, and only a checked of true as ticked', () => {
    const value = doc(
      todoList(todo(true, p()), todo(false, p(t('   '))), todo('true', p(t('a string'))), {
        type: 'taskItem',
        content: [p(t('no checked'))],
      }),
    );

    expect(docTodos(value)).toEqual([
      { text: '', checked: true, dates: [], mentions: [] },
      { text: '', checked: false, dates: [], mentions: [] },
      { text: 'a string', checked: false, dates: [], mentions: [] },
      { text: 'no checked', checked: false, dates: [], mentions: [] },
    ]);
  });

  it('reads a line as docToText does', () => {
    const line = p(t('  Gọi '), chip('user', 'u-1', 'An'), hardBreak, t('lúc 9h  '));

    expect(docTodos(doc(todoList(todo(false, line))))[0]?.text).toBe(docToText(doc(line)));
  });

  it('finds nothing in a document with no to-do items', () => {
    expect(docTodos(doc(p(t('No items')), bullets(p(t('A bullet')))))).toEqual([]);
    expect(docTodos(doc())).toEqual([]);
  });
});
