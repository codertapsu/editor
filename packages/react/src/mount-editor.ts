import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import type { MountedEditor } from './models/mounted-editor.model.js';
import type { RichEditorHandle } from './models/rich-editor-handle.model.js';
import type { RichEditorProps } from './models/rich-editor-props.model.js';
import { RichEditor } from './rich-editor.js';

/** Mounts so far: each root gets its own prefix for the ids it makes. */
let mounts = 0;

/**
 * Puts a RichEditor in `element`, for a page that is not built with React
 * (Angular, Vue, Svelte, plain DOM). React draws it in its own root there,
 * asynchronously: the handle comes once the editor is built (onReady, or
 * `handle`). `update` changes props, `destroy` takes the editor out.
 */
export function mountEditor(element: HTMLElement, props: RichEditorProps = {}): MountedEditor {
  // Two editors on a page are two roots: without a prefix, their ids (useId) would repeat.
  const root = createRoot(element, { identifierPrefix: `zre${++mounts}-` });
  let current = props;
  let handle: RichEditorHandle | null = null;
  let destroyed = false;

  const onReady = (next: RichEditorHandle | null): void => {
    handle = next;
    current.onReady?.(next);
  };
  const render = (): void => root.render(createElement(RichEditor, { ...current, onReady }));
  render();

  return {
    get handle() {
      return handle;
    },
    update(next) {
      if (destroyed) {
        return;
      }
      current = { ...current, ...next };
      render();
    },
    destroy() {
      destroyed = true;
      // A second unmount does nothing.
      root.unmount();
      handle = null;
    },
  };
}
