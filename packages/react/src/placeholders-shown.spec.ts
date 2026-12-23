import { type Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { join } from 'node:path';
import { compile } from 'sass';

import type { MountedEditor } from './models/mounted-editor.model.js';
import { mountEditor } from './mount-editor.js';

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const css = compile(join(__dirname, '../scss/editor.scss'), {
  loadPaths: [join(__dirname, '../node_modules')],
  style: 'expanded',
}).css;
/** What the stylesheet draws a placeholder's words in, the pseudo-element left off: jsdom draws none. */
const DRAWN_IN = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
  .filter(([, , body]) => body?.includes('content: attr(data-placeholder);'))
  .flatMap(([, selectors]) => (selectors ?? '').split(','))
  .map((selector) => selector.trim().replace(/::before$/, ''));

describe('what goes in an empty place', () => {
  const placeholder = 'Viết gì đó';
  let element: HTMLElement;
  let mounted: MountedEditor | null = null;

  /** The words on show: there, and drawn by the stylesheet. */
  const shown = () =>
    [...element.querySelectorAll('[data-placeholder]')]
      .filter((node) => DRAWN_IN.some((selector) => node.matches(selector)))
      .map((node) => node.getAttribute('data-placeholder'));
  const doc = () => element.querySelector('.zre__doc');
  const takesEdits = (takes: boolean) =>
    vi.waitFor(() => expect(doc()?.getAttribute('contenteditable')).toBe(String(takes)));

  beforeEach(() => {
    element = document.body.appendChild(document.createElement('div'));
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    element.remove();
  });

  it('shows once the text that was still on its way turned out to be none, not before', async () => {
    mounted = mountEditor(element, { ready: false, placeholder });
    await takesEdits(false);
    expect(shown()).toEqual([]);

    mounted.update({ ready: true });
    await takesEdits(true);
    expect(shown()).toEqual([placeholder]);
  });

  it('shows while the editor takes edits, one made read-only too, and never while it takes none', async () => {
    mounted = mountEditor(element, { readOnly: true, placeholder });
    await takesEdits(false);
    expect(shown()).toEqual([]);

    mounted.update({ readOnly: false });
    await takesEdits(true);
    expect(shown()).toEqual([placeholder]);

    mounted.update({ readOnly: true });
    await takesEdits(false);
    expect(shown()).toEqual([]);
  });

  const answer = { type: 'paragraph', content: [{ type: 'text', text: 'Đáp' }] };
  it.each([
    [
      'section',
      'Section title',
      {
        type: 'details',
        attrs: { open: true },
        content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [answer] }],
      },
    ],
    ['step', 'Step title', { type: 'steps', content: [{ type: 'step', content: [{ type: 'stepTitle' }, answer] }] }],
  ])("shows in a %s's empty title the caret is in, in an editor that opened later", async (_what, words, block) => {
    mounted = mountEditor(element, { readOnly: true, placeholder, defaultValue: { type: 'doc', content: [block] } });
    await takesEdits(false);
    expect(shown()).toEqual([]);

    mounted.update({ readOnly: false });
    await takesEdits(true);
    expect(shown()).toEqual([words]);
  });

  it('shows again as soon as all the text is gone, emptied at one go too', async () => {
    mounted = mountEditor(element, { placeholder, defaultValue: 'Đã gửi' });
    await vi.waitFor(() => expect(mounted?.handle).toBeTruthy());
    expect(shown()).toEqual([]);

    // One change, as a page empties a sent comment, or Select all and Delete do.
    mounted.handle?.setContent('');
    expect(shown()).toEqual([placeholder]);

    mounted.handle?.setContent('Còn chữ');
    expect(shown()).toEqual([]);
  });

  it('shows in a text of empty lines, as Select all and Delete leave on a phone, on the first with the caret', async () => {
    const texts = ['Một', 'Hai'].map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] }));
    mounted = mountEditor(element, { placeholder, defaultValue: { type: 'doc', content: texts } });
    await vi.waitFor(() => expect(mounted?.handle).toBeTruthy());
    const { editor } = doc() as unknown as { editor: Editor };

    // From the first letter to the last, in one change, which keeps both lines.
    const { tr, schema } = editor.state;
    const line = schema.nodes['paragraph']!.create();
    tr.replaceWith(0, tr.doc.content.size, [line, line]).setSelection(TextSelection.create(tr.doc, 1));
    editor.view.dispatch(tr);
    expect(shown()).toEqual([placeholder]);
  });

  it('never shows in an empty line of a text, the first one neither', async () => {
    const empty = { type: 'paragraph' };
    const lines = [empty, { type: 'paragraph', content: [{ type: 'text', text: 'Một' }] }, empty];
    mounted = mountEditor(element, { placeholder, defaultValue: { type: 'doc', content: lines } });
    await vi.waitFor(() => expect(mounted?.handle).toBeTruthy());
    const { editor } = doc() as unknown as { editor: Editor };

    for (const at of [1, editor.state.doc.content.size - 1]) {
      editor.commands.setTextSelection(at);
      // The caret is in it, and it is empty.
      expect(element.querySelectorAll('p.is-empty')).toHaveLength(1);
      expect(shown()).toEqual([]);
    }
  });

  it('is drawn in the empty text, a step’s title and a section’s, and nothing else', () => {
    expect(DRAWN_IN.map((selector) => selector.split(' ').at(-1))).toEqual([
      'p.is-empty:first-child',
      'p[data-type=step-title].is-empty',
      'summary.is-empty',
    ]);
  });
});
