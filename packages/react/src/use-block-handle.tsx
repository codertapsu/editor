import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useState } from 'react';

import type { EditorTranslate } from './rich-editor-i18n.js';

type HandleCode = typeof import('./block-handle.js');

/** The grip's code, loaded as one is first needed. A load that failed is asked for again. */
let handleCode: Promise<HandleCode> | null = null;
function loadHandle(): Promise<HandleCode> {
  handleCode ??= import(/* webpackChunkName: "editor-block-handle" */ './block-handle.js').catch((error: unknown) => {
    handleCode = null;
    throw error;
  });

  return handleCode;
}

/**
 * The grip that drags blocks, where the editor offers it: with a mouse beside
 * the block it is over (BlockHandle), by touch beside the one the caret is in
 * (TouchBlockHandle; `enabled` while the text is being written in). A chunk
 * of its own, loaded as a mouse first moves over the editor, or as a finger's
 * is first enabled. Draws nothing until then, nor where it cannot be loaded:
 * Move up and Move down are in the dock.
 */
export function useBlockHandle(
  editor: Editor | null,
  { enabled, touch, translate }: { enabled: boolean; touch: boolean; translate: EditorTranslate },
): ReactNode {
  const [code, setCode] = useState<HandleCode | null>(null);

  useEffect(() => {
    const root = enabled && !code ? editor?.view.dom.closest<HTMLElement>('.zre') : null;
    if (!root) {
      return undefined;
    }
    let gone = false;
    const load = (failed: () => void) => {
      loadHandle().then(
        (loaded) => {
          if (!gone) {
            setCode(loaded);
          }
        },
        () => {
          if (!gone) {
            failed();
          }
        },
      );
    };
    const come = ({ pointerType }: PointerEvent) => {
      if (pointerType === 'mouse') {
        root.removeEventListener('pointermove', come);
        load(() => root.addEventListener('pointermove', come));
      }
    };
    if (touch) {
      // One that fails is asked for again as the text next takes the focus.
      load(() => undefined);
    } else {
      root.addEventListener('pointermove', come);
    }

    return () => {
      gone = true;
      root.removeEventListener('pointermove', come);
    };
  }, [editor, enabled, touch, code]);

  if (!enabled || !editor || !code) {
    return null;
  }
  const Handle = touch ? code.TouchBlockHandle : code.BlockHandle;

  return <Handle editor={editor} translate={translate} />;
}
