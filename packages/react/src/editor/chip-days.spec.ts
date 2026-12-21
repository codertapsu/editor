import { createSchemaExtensions } from '@codertapsu/editor-core';
import { getSchema, type JSONContent } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';

import { type ChipDay, chipDaysPlugin } from './chip-days.js';

// Monday 21 December 2026, mid-morning, in the runtime's own zone.
const MONDAY = new Date(2026, 11, 21, 10, 30);

const schema = getSchema(createSchemaExtensions());
const text = (value: string): JSONContent => ({ type: 'text', text: value });
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const chip = (kind: string, id: string, label: string): JSONContent => ({
  type: 'mention',
  attrs: { kind, id, label },
});
const todo = (checked: boolean, ...content: JSONContent[]): JSONContent => ({
  type: 'taskItem',
  attrs: { checked },
  content: [p(...content)],
});

function stateOf(content: JSONContent[]) {
  const plugin = chipDaysPlugin(() => MONDAY);
  const state = EditorState.create({
    doc: ProseMirrorNode.fromJSON(schema, { type: 'doc', content }),
    plugins: [plugin],
  });

  return { plugin, state };
}

describe('the days of date chips', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads a long to-do list as text is typed, with no position looked up per chip', () => {
    const items = Array.from({ length: 400 }, (_, index) =>
      todo(index % 2 === 1, text(`Việc ${index + 1} `), chip('date', '2026-12-18', 'Thứ 6, 18/12/2026')),
    );
    const { plugin, state } = stateOf([{ type: 'taskList', content: items }]);
    const typed = state.tr.insertText('!', 3);
    const resolve = vi.spyOn(ProseMirrorNode.prototype, 'resolve');
    const next = state.apply(typed);

    // A few for the selection, none per chip.
    expect(resolve.mock.calls.length).toBeLessThan(10);
    const days = plugin.getState(next)?.decorations.find() ?? [];
    expect(days).toHaveLength(400);
    // Overdue on each unticked to-do only.
    expect(days.filter((day) => (day.spec as ChipDay).zreChipOverdue)).toHaveLength(200);
  });

  it('reads nothing as text is typed in a note with no date chip, and reads one put in', () => {
    const { plugin, state } = stateOf([p(text('Ghi chú'))]);
    const before = plugin.getState(state);
    const typed = state.apply(state.tr.insertText('!', 3));

    expect(plugin.getState(typed)).toBe(before);
    const dated = typed.apply(
      typed.tr.insert(1, ProseMirrorNode.fromJSON(schema, chip('date', '2026-12-18', 'Thứ 6, 18/12/2026'))),
    );
    expect(plugin.getState(dated)?.decorations.find()).toHaveLength(1);
  });
});
