import { getEditorSchema } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';

import { asTemplate, templateName } from './own-template.js';

const text = (value: string, marks?: JSONContent['marks']): JSONContent => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const p = (...content: JSONContent[]): JSONContent =>
  content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' };
/** A line left with nothing on it. */
const p2 = (): JSONContent => ({ type: 'paragraph', content: [] });
const heading = (value: string): JSONContent => ({ type: 'heading', attrs: { level: 2 }, content: [text(value)] });
const chip = (kind: string | null, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: 'doc', content });

describe('asTemplate', () => {
  it('makes to-dos not done, nested ones too, and leaves everything else of them', () => {
    const list = (checked: boolean): JSONContent => ({
      type: 'taskList',
      content: [
        {
          type: 'taskItem',
          attrs: { checked },
          content: [
            p(text('Đặt phòng')),
            { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked }, content: [p(text('Gọi'))] }] },
          ],
        },
      ],
    });
    expect(asTemplate(doc(list(true)))).toEqual(doc(list(false)));
  });

  it('keeps a person as the words of their name, in the formatting it had, and every other chip', () => {
    const bold = [{ type: 'bold' }];
    const given = doc(
      p(
        text('Hỏi '),
        { ...chip('user', 'mai', 'Mai Võ'), marks: bold },
        text(' trước '),
        chip('date', '2026-12-25', 'Thứ 6'),
      ),
      // Stored without a kind, as before there were others: a person's.
      p(chip(null, 'an', 'An'), chip('task', 't-1', 'Kế hoạch'), chip('user', '', '')),
    );
    expect(asTemplate(given)).toEqual(
      doc(
        p(text('Hỏi '), text('Mai Võ', bold), text(' trước '), chip('date', '2026-12-25', 'Thứ 6')),
        p(text('An'), chip('task', 't-1', 'Kế hoạch')),
      ),
    );
  });

  it("leaves out the tasks made of the document's own to-dos, with the space before each, and no other", () => {
    const isOwn = ({ attrs }: JSONContent) => attrs?.['id'] === 'own';
    const own = chip('task', 'own', 'Gọi Mai');
    const item = (...content: JSONContent[]): JSONContent => ({
      type: 'taskList',
      content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(...content)] }],
    });
    const other = chip('task', 't-1', 'Kế hoạch');

    expect(asTemplate(doc(item(text('Gọi Mai '), own), item(other, text(' '), own), item(own)), isOwn)).toEqual(
      doc(item(text('Gọi Mai')), item(other), { ...item(), content: [{ ...item().content?.[0], content: [p2()] }] }),
    );
    expect(asTemplate(doc(item(text('Gọi Mai '), own)))).toEqual(doc(item(text('Gọi Mai '), own)));
  });

  it('gives a document the schema takes, and leaves the one it was given as it was', () => {
    const given = doc(p(chip('user', 'mai', 'Mai')), p());
    const before = structuredClone(given);
    expect(() => getEditorSchema().nodeFromJSON(asTemplate(given)).check()).not.toThrow();
    expect(given).toEqual(before);
  });
});

describe('templateName', () => {
  const named = (title: string | null | undefined, ...content: JSONContent[]) =>
    templateName(getEditorSchema().nodeFromJSON(doc(...content)), title);

  it("is the page's name for the document, else its first heading, else its first line with words", () => {
    const content = [p(), p(text('Xin chào '), chip('user', 'mai', 'Mai')), heading('Kế hoạch   tuần')];
    expect(named(' Tuần 52 ', ...content)).toBe('Tuần 52');
    expect(named('  ', ...content)).toBe('Kế hoạch tuần');
    expect(named(undefined, ...content.slice(0, 2))).toBe('Xin chào @Mai');
    expect(named(null, p())).toBe('');
  });

  it('is 80 characters at most, none cut in two', () => {
    const name = named('📝'.repeat(90), p());
    expect(Array.from(name)).toHaveLength(80);
    // encodeURIComponent throws on half a pair.
    expect(() => encodeURIComponent(name)).not.toThrow();
  });
});
