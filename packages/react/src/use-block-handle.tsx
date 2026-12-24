import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useState } from 'react';

import type { EditorTranslate } from './rich-editor-i18n.js';

type HandleCode = typeof import('./block-handle.js');

/** The handle's code, loaded as a mouse first comes to an editor that has one. A load that failed is asked for again. */
let handleCode: Promise<HandleCode> | null = null;
function loadHandle(): Promise<HandleCode> {
  handleCode ??= import(/* webpackChunkName: "editor-block-handle" */ './block-handle.js').catch((error: unknown) => {
    handleCode = null;
    throw error;
  });

  return handleCode;
}

/**
 * The handle that drags blocks with a mouse (BlockHandle), where the editor
 * offers it: a chunk of its own, loaded as a mouse first moves over the
 * editor, since a finger never needs it. Draws nothing until then, nor where
 * it cannot be loaded: Move up and Move down are in the dock.
 */
export function useBlockHandle(
  editor: Editor | null,
  { enabled, translate }: { enabled: boolean; translate: EditorTranslate },
): ReactNode {
  const [Handle, setHandle] = useState<HandleCode['BlockHandle'] | null>(null);

  useEffect(() => {
    const root = enabled && !Handle ? editor?.view.dom.closest<HTMLElement>('.zre') : null;
    if (!root) {
      return undefined;
    }
    let gone = false;
    const come = ({ pointerType }: PointerEvent) => {
      if (pointerType !== 'mouse') {
        return;
      }
      root.removeEventListener('pointermove', come);
      loadHandle().then(
        (code) => {
          if (!gone) {
            setHandle(() => code.BlockHandle);
          }
        },
        () => {
          if (!gone) {
            root.addEventListener('pointermove', come);
          }
        },
      );
    };
    root.addEventListener('pointermove', come);

    return () => {
      gone = true;
      root.removeEventListener('pointermove', come);
    };
  }, [editor, enabled, Handle]);

  return enabled && editor && Handle ? <Handle editor={editor} translate={translate} /> : null;
}
