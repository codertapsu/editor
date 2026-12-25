import { type AnyExtension, Extension } from '@tiptap/core';
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import type { Transaction } from '@tiptap/pm/state';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
  yUndoPluginKey,
} from '@tiptap/y-tiptap';
import * as Y from 'yjs';

import type { EditorCollaboration } from '../models/editor-collaboration.model.js';
import type { LivePassages } from '../models/live-passages.model.js';

import { TableRepairAfterSync } from './table-repair-after-sync.js';
import { describeKeyDrift, pluginKeyName } from './y-keys.js';

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/**
 * How the shared document keeps a passage (LivePassages): by its first
 * character and its last, which Yjs finds again wherever they went. By the
 * last rather than by what comes after it, so that what is written right
 * after a passage is not of it. With the version of the document where the
 * host tells one, as the same places are others in a document made anew.
 */
const livePassages = (version: () => string | null | undefined): Extension =>
  Extension.create({
    name: 'zreLivePassages',

    addStorage(): LivePassages {
      const stamp = () => encodeURIComponent(version() ?? '');

      return {
        keep: (state, from, to) => {
          const sync = ySyncPluginKey.getState(state);
          if (!sync?.binding || from >= to) {
            return null;
          }
          const { mapping } = sync.binding;
          const [first, last] = [from, to - 1].map((at) =>
            toBase64(
              Y.encodeRelativePosition(
                absolutePositionToRelativePosition(at, sync.type, mapping) as Y.RelativePosition,
              ),
            ),
          );

          return `${stamp()} ${first} ${last}`;
        },
        find: (state, mark) => {
          const sync = ySyncPluginKey.getState(state);
          const [made, ...places] = mark.split(' ');
          if (!sync?.binding || made !== stamp() || places.length !== 2) {
            return null;
          }
          const { doc, type } = sync;
          try {
            const [first, last] = places.map((place) => Y.decodeRelativePosition(fromBase64(place)));
            const at = (place: Y.RelativePosition | undefined) =>
              place ? relativePositionToAbsolutePosition(doc, type, place, sync.binding.mapping) : null;
            const [from, end] = [at(first), at(last)];
            // The last character gone, its place is where the next one begins: nothing more is of the passage.
            const alive = last?.item ? !Y.getItem(doc.store, last.item).deleted : true;
            const to = end === null ? null : end + (alive ? 1 : 0);

            return from !== null && to !== null && from < to ? { from, to } : null;
          } catch {
            return null;
          }
        },
      };
    },
  });

/**
 * What binds an editor to a shared document (RichEditorRoot's
 * `collaboration`): the Yjs binding, tables repaired after each sync, and
 * the others' carets, named and coloured. Built once per editor: the user is
 * read now.
 *
 * Only a live editor imports this module, so the comment and description
 * editors never download the Yjs binding.
 */
export function collaborationExtensions(config: EditorCollaboration): AnyExtension[] {
  const { user } = config;

  return [
    Collaboration.configure({ document: config.doc, field: config.field }),
    TableRepairAfterSync,
    livePassages(config.version ?? (() => null)),
    CollaborationCaret.configure({
      provider: config.provider,
      user: { id: user.id, name: user.name, color: user.color },
    }),
  ];
}

/**
 * The name extension-collaboration reads a transaction's sync meta by: the
 * key of the y-tiptap its plugins come from, whichever copy that is.
 */
function collaborationSyncKey(): string {
  let name = '';
  isChangeOrigin({
    getMeta: (key: unknown) => {
      name = pluginKeyName(key);

      return undefined;
    },
  } as unknown as Transaction);

  return name;
}

/**
 * Null while y-tiptap's plugin keys have the names the editor reads them by
 * (y-keys.ts); else what they are. Another copy of y-tiptap, or a PluginKey
 * of the same name made before its own, numbers them on, and every read of a
 * live note's sync and undo state would find nothing. The wrapper reports it
 * once.
 */
export const yKeyDrift = describeKeyDrift(collaborationSyncKey(), pluginKeyName(yUndoPluginKey));
