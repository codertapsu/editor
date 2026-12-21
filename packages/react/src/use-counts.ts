import { textLanguage } from '@codertapsu/editor-render';
import type { Editor } from '@tiptap/core';
import { useMemo, useRef } from 'react';

import { createCounts } from './editor/counts.js';
import { useEditorHost } from './editor-host.js';
import type { EditorCounts } from './models/editor-counts.model.js';

/**
 * `editor`'s words, characters and reading time (createCounts), counted in
 * the editor's language, as the host gives it when they are counted. One
 * store for the editor's life, null until it is built. It counts nothing
 * until something shows the counts (CountsFooter, CountsSheet) or the host
 * asks (the handle's characterCount).
 */
export function useCounts(editor: Editor | null): EditorCounts | null {
  // Read when counting: the language the host gives then.
  const current = useEditorHost();
  const host = useRef(current);
  host.current = current;

  return useMemo(
    () => (editor ? createCounts(editor, () => textLanguage(host.current.i18n?.locale())) : null),
    [editor],
  );
}
