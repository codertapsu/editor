import type { JSONContent } from '@tiptap/core';
import { createElement, useEffect, useReducer } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { MockInstance } from 'vitest';

import type { RichEditorRootProps } from './rich-editor-root.js';
import { RichEditor } from './rich-editor.js';

/** What the stand-in editor was built with, and how to make it draw again. */
const built: unknown[] = [];
let reportChange: ((doc: JSONContent) => void) | null = null;
let redraw: (() => void) | null = null;
let breaks = false;

// A stand-in for the editor, which records what it was built from and can be made to break.
vi.mock('./rich-editor-root.js', () => ({
  RichEditorRoot: (props: RichEditorRootProps) => {
    const [, draw] = useReducer((count: number) => count + 1, 0);
    redraw = draw;
    reportChange = props.onChange;
    if (breaks) {
      throw new Error('the editor broke');
    }
    useEffect(() => {
      built.push(props.initialValue);
      // eslint-disable-next-line react-hooks/exhaustive-deps -- records what each mount was built from
    }, []);
    return createElement('div', { className: 'stand-in' });
  },
}));

/** Waits on real timers: React schedules its commits. */
async function until(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const paragraph = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

describe('RichEditor', () => {
  let element: HTMLElement;
  let root: Root;
  let logged: MockInstance<typeof console.error>;

  beforeEach(() => {
    built.length = 0;
    breaks = false;
    element = document.createElement('div');
    root = createRoot(element);
    // React reports an error its boundary caught on the console too.
    logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    root.unmount();
    logged.mockRestore();
  });

  it('builds the editor anew from the last document it reported, when Retry follows a break', async () => {
    const onChange = vi.fn();
    const onError = vi.fn();
    root.render(createElement(RichEditor, { defaultValue: 'Một', onChange, onError }));
    await until(() => built.length === 1);
    expect(built).toEqual(['Một']);

    // Typing reports changes; nothing draws RichEditor again.
    reportChange?.(paragraph('Một hai'));
    expect(onChange).toHaveBeenLastCalledWith(paragraph('Một hai'));

    breaks = true;
    redraw?.();
    await until(() => element.querySelector('.zre-error') !== null);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(element.querySelector('.stand-in')).toBeNull();

    breaks = false;
    element.querySelector<HTMLButtonElement>('.zre-error__retry')?.click();
    await until(() => built.length === 2);
    expect(built[1]).toEqual(paragraph('Một hai'));
    expect(element.querySelector('.zre-error')).toBeNull();
  });

  it('starts from defaultValue until the editor reports a change', async () => {
    root.render(createElement(RichEditor, { defaultValue: '<p>Một</p>' }));
    await until(() => built.length === 1);

    breaks = true;
    redraw?.();
    await until(() => element.querySelector('.zre-error') !== null);
    breaks = false;
    element.querySelector<HTMLButtonElement>('.zre-error__retry')?.click();
    await until(() => built.length === 2);
    expect(built).toEqual(['<p>Một</p>', '<p>Một</p>']);
  });
});
