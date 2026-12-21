import type { JSONContent } from '@tiptap/core';

import { plainText, todoName } from './todo-name.js';

const text = (value: string): JSONContent => ({ type: 'text', text: value });
const line = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const mention = (id: string, label?: string): JSONContent => ({
  type: 'mention',
  attrs: { id, ...(label ? { label } : {}), kind: 'user' },
});

describe("a to-do's name", () => {
  it('is its own line as plain text: a mention as its name, a line break as a space', () => {
    expect(todoName(line(text('Gọi '), mention('u1', 'Lan'), { type: 'hardBreak' }, text('về hợp đồng')))).toBe(
      'Gọi @Lan về hợp đồng',
    );
  });

  it('is only its own line, never what is indented under it', () => {
    const item: JSONContent = {
      type: 'taskItem',
      attrs: { checked: true },
      content: [
        line(text('Chuẩn bị họp')),
        {
          type: 'taskList',
          content: [{ type: 'taskItem', attrs: { checked: false }, content: [line(text('Đặt phòng'))] }],
        },
        line(text('Ghi chú')),
      ],
    };

    expect(todoName(item.content?.[0])).toBe('Chuẩn bị họp');
  });

  it('runs its spaces together, as typed otherwise', () => {
    expect(todoName(line(text('  Mua \u00a0\t sữa  ')))).toBe('Mua sữa');
  });

  it("is empty for an empty line, for the caller to say so in the reader's language", () => {
    expect(todoName({ type: 'paragraph' })).toBe('');
    expect(todoName(line(text('   ')))).toBe('');
    expect(todoName(undefined)).toBe('');
    expect(todoName({ type: 'heading', attrs: { level: 2 }, content: [text('Tiêu đề')] })).toBe('');
  });

  it('reads a task’s, a note’s or a day’s chip as its label alone, without the "@" before a person', () => {
    const chip = (kind: string, id: string, label: string): JSONContent => ({
      type: 'mention',
      attrs: { id, label, kind },
    });

    expect(
      todoName(
        line(
          text('Xem '),
          chip('task', 't-1', 'Plan the launch'),
          text(' trước '),
          chip('date', '2026-12-25', 'Thứ 6, 25/12/2026'),
        ),
      ),
    ).toBe('Xem Plan the launch trước Thứ 6, 25/12/2026');
    // One without a label reads as its id, as it is drawn; a kind the read view does not know keeps "@".
    expect(plainText([chip('note', 'n-1', ''), text(' '), chip('constructor', 'x-1', 'Odd one')])).toBe('n-1 @Odd one');
  });

  it("reads inline content as the read view's table of contents does", () => {
    expect(plainText([text('A '), mention('u2'), { type: 'hardBreak' }, text('B')])).toBe('A @u2 B');
    expect(plainText(undefined)).toBe('');
  });
});
