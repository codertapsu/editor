import type { AnyExtension } from '@tiptap/core';
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import type { Transaction } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';

import type { EditorCollaboration } from '../models/editor-collaboration.model.js';

import { TableRepairAfterSync } from './table-repair-after-sync.js';
import { describeKeyDrift, pluginKeyName } from './y-keys.js';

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
