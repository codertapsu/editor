import { safeMediaSrc } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { selectedMedia } from './editor/media.js';
import { findAgain, type TrackedChanges, trackChanges } from './editor/track-changes.js';
import type { ImagePolicy } from './models/image-policy.model.js';
import { addEditorWords, type EditorTranslate } from './rich-editor-i18n.js';

type SheetCode = typeof import('./mobile/picture-sheet.js');

/**
 * The sheet that crops and draws, with its own Vietnamese (addEditorWords): a
 * chunk of its own, loaded on the first press, since most editing never needs
 * it. One request, shared; one that fails is asked for again by the next press.
 */
let sheetCode: Promise<SheetCode> | null = null;
function loadPictureSheet(): Promise<SheetCode> {
  sheetCode ??= import(/* webpackChunkName: "editor-picture" */ './mobile/picture-sheet.js').then(
    (code) => {
      addEditorWords(code.PICTURE_EDIT_VI);

      return code;
    },
    (error: unknown) => {
      sheetCode = null;
      throw error;
    },
  );

  return sheetCode;
}

/** The picture being edited: where it was, and its address as it is stored, which tells it from another. */
export interface EditedPicture {
  pos: number;
  src: unknown;
}

interface PictureEditOptions {
  /** Whether a picture may be edited: the editor takes edits, and files. */
  enabled: boolean;
  /** How large a picture may be saved (EditorHost.imagePolicy). */
  policy: ImagePolicy | false | undefined;
  fullScreen: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Sends the edited picture, and puts it in the place of the one that was opened. */
  replace: (file: File, picture: EditedPicture) => void;
  /** The notice under the editor: a sheet that cannot load says so there. */
  notify: (text: string | null) => void;
  translate: EditorTranslate;
}

/** What the editor's root needs of it: what opens it on the selected picture, and the sheet, where the root draws it. */
interface PictureEditOffer {
  /** Null where no picture may be edited. */
  open: (() => void) | null;
  /** Whether the sheet is open, or its code on the way: the dock makes way meanwhile. */
  isOpen: boolean;
  view: ReactNode;
}

/**
 * "Crop and draw" on the selected picture: its sheet (mobile/picture-sheet),
 * and the picture that comes out of it, which goes in as a replaced one does,
 * uploaded first, as one step that Undo takes back.
 */
export function usePictureEdit(editor: Editor | null, options: PictureEditOptions): PictureEditOffer {
  const latest = useRef(options);
  latest.current = options;
  const [picture, setPicture] = useState<EditedPicture | null>(null);
  const [Sheet, setSheet] = useState<SheetCode['PictureSheet'] | null>(null);
  // Every change since it was opened, a collaborator's: it is found again after them.
  const changes = useRef<TrackedChanges | null>(null);
  const { enabled, translate: t } = options;

  useEffect(() => () => changes.current?.stop(), []);

  // Not theirs to change any more: what was done could go nowhere.
  useEffect(() => {
    if (!enabled) {
      setPicture(null);
    }
  }, [enabled]);

  const open = () => {
    const selected = editor && selectedMedia(editor.state);
    if (!editor || selected?.node.type.name !== 'image') {
      return;
    }
    const opened = { pos: selected.pos, src: selected.node.attrs['src'] as unknown };
    changes.current?.stop();
    changes.current = trackChanges(editor);
    setPicture(opened);
    loadPictureSheet().then(
      (code) => setSheet(() => code.PictureSheet),
      () => {
        changes.current?.stop();
        setPicture((now) => (now === opened ? null : now));
        latest.current.notify(
          latest.current.translate(
            'rich-editor.picture-unavailable',
            "Couldn't open the picture editor. Check your connection and try again.",
          ),
        );
      },
    );
  };
  const src = picture ? safeMediaSrc(picture.src) : null;
  // The picture stays selected, its row there again.
  const close = () => {
    changes.current?.stop();
    setPicture(null);
    editor?.commands.focus();
  };
  const save = (file: File, { pos, src: stored }: EditedPicture) => {
    const now =
      editor && changes.current
        ? findAgain(
            editor.state.doc,
            changes.current,
            pos,
            ({ type, attrs }) => type.name === 'image' && attrs['src'] === stored,
          )
        : null;
    close();
    if (now === null) {
      latest.current.notify(t('rich-editor.picture-gone', "The picture isn't here any more, so nothing was changed."));
    } else {
      latest.current.replace(file, { pos: now, src: stored });
    }
  };

  return {
    open: enabled ? open : null,
    isOpen: picture !== null,
    view:
      picture && src && Sheet ? (
        <Sheet
          src={src}
          policy={options.policy}
          fullScreen={options.fullScreen}
          container={options.container}
          onSave={(file) => save(file, picture)}
          onClose={close}
          translate={t}
        />
      ) : null,
  };
}
