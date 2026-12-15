import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { fixTablesKey } from '@tiptap/pm/tables';

import { isSyncChange } from './y-keys.js';

/** Whether the transaction being applied came from the Yjs sync; those appended to it inherit it. */
const fromSyncKey = new PluginKey<boolean>('zraTableRepairAfterSync');

/**
 * On a live note, the repair prosemirror-tables makes after the Yjs sync is
 * dropped.
 *
 * Two people changing one table's structure at once leave the new row a cell
 * short once they sync. prosemirror-tables repairs a table after any
 * transaction that touched it, the sync's included, on every client, and
 * y-tiptap publishes a repair made during the sync with that client's next
 * edit, wherever it is. When two publish before hearing each other, Yjs keeps
 * both, and the table gains a column. Dropped, the table stays as the sync
 * left it, the same for everyone, until someone acts on it: withTableRepair
 * then repairs it first, as a local edit.
 *
 * Only prosemirror-tables' own repair carries fixTablesKey: the repairs made
 * on purpose clear it (repairTables, and Tiptap's fixTables command as
 * withTableRepair overrides it), so nothing else is ever dropped here.
 */
export const TableRepairAfterSync = Extension.create({
  name: 'zraTableRepairAfterSync',

  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: fromSyncKey,
        state: {
          init: () => false,
          apply: (tr, fromSync) => (tr.getMeta('appendedTransaction') ? fromSync : isSyncChange(tr)),
        },
        // An appended transaction is filtered against the state its root made.
        filterTransaction: (tr, state) => !(tr.getMeta(fixTablesKey) && fromSyncKey.getState(state)),
      }),
    ];
  },
});
