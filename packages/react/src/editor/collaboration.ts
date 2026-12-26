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

type Sync = NonNullable<ReturnType<typeof ySyncPluginKey.getState>>;

/**
 * A place in the shared document, tied to what stands right after it, or right
 * before it: a character, or a chip. It stays beside that, whatever is written
 * there. y-tiptap ties every place to what stands before it, and one beside a
 * chip to the text on its other side, or to the end of the line.
 */
function tiedPlace({ type, doc, binding }: Sync, at: number, to: 'after' | 'before'): Y.RelativePosition | null {
  const near = absolutePositionToRelativePosition(at, type, binding.mapping) as Y.RelativePosition;
  const place = Y.createAbsolutePositionFromRelativePosition(near, doc);
  if (!place) {
    return null;
  }
  const side = to === 'after' ? 0 : -1;
  const { type: text, index } = place;
  if (text instanceof Y.XmlText && index === (to === 'after' ? text.length : 0)) {
    // At a text's own end: a chip may stand there, beside it in the line.
    const chip = to === 'after' ? text.nextSibling : text.prevSibling;
    if (chip instanceof Y.XmlElement) {
      const line = text.parent as Y.XmlElement;

      return Y.createRelativePositionFromTypeIndex(line, line.toArray().indexOf(chip) - side, side);
    }
  }

  return Y.createRelativePositionFromTypeIndex(text, index, side);
}

/** The same thing's other side: both are one place once it is gone. */
const otherSide = ({ type, tname, item, assoc }: Y.RelativePosition): Y.RelativePosition =>
  new Y.RelativePosition(type, tname, item, assoc < 0 ? 0 : -1);

/**
 * How the shared document keeps a passage (LivePassages): by its first
 * character and its last, which Yjs finds again wherever they went, so that
 * what is written right before it or right after is not of it; and by what
 * stood after it, for a last character written anew. With the version of the
 * document where the host tells one, as the same places are others in a
 * document made anew.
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
          const places = [
            tiedPlace(sync, from, 'after'),
            tiedPlace(sync, to, 'before'),
            tiedPlace(sync, to, 'after'),
          ].filter((place) => place !== null);

          return places.length === 3
            ? [stamp(), ...places.map((place) => toBase64(Y.encodeRelativePosition(place)))].join(' ')
            : null;
        },
        find: (state, mark) => {
          const sync = ySyncPluginKey.getState(state);
          const [made, ...places] = mark.split(' ');
          if (!sync?.binding || made !== stamp() || places.length !== 3) {
            return null;
          }
          const { doc, type } = sync;
          try {
            const [first, last, next] = places.map((place) => Y.decodeRelativePosition(fromBase64(place))) as [
              Y.RelativePosition,
              Y.RelativePosition,
              Y.RelativePosition,
            ];
            const at = (place: Y.RelativePosition): number | null =>
              relativePositionToAbsolutePosition(doc, type, place, sync.binding.mapping);
            const [from, end] = [at(first), at(last)];
            if (from === null || end === null || from >= end) {
              return null;
            }
            // Its last character is gone: written anew ("ma" to "má"), maybe, which Yjs puts after the old one. What
            // stands there now, as far as it is one word, and up to what stood after the passage.
            const edge = end === at(otherSide(last)) ? at(next) : null;
            const anew = edge === null || edge <= end ? '' : state.doc.textBetween(end, edge, ' ', ' ');

            return { from, to: end + (/^[\p{L}\p{M}\p{N}]*/u.exec(anew)?.[0].length ?? 0) };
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
