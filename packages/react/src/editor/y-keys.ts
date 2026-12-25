import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';

/**
 * y-tiptap's plugin keys, by name. A plugin's state and a transaction's meta
 * are stored under the key's name, so reading them needs no y-tiptap: the
 * comment and description editors never download it, which importing its
 * keys would make them do. Only a live note's editor loads it.
 *
 * y-tiptap makes them with `new PluginKey('y-sync')` and `('y-undo')`, which
 * get these names as the first keys of their names: never make one with
 * those names here. y-keys.spec.ts checks them against y-tiptap's, and the
 * note editor reports it if they ever differ at run time (`yKeyDrift`).
 */
export const Y_SYNC = 'y-sync$';
export const Y_UNDO = 'y-undo$';

/** The state of y-tiptap's sync plugin: the binding between the editor and the shared document. */
export type SyncState = NonNullable<ReturnType<typeof ySyncPluginKey.getState>>;
/** The state of y-tiptap's undo plugin: Yjs's undo manager. */
export type UndoState = NonNullable<ReturnType<typeof yUndoPluginKey.getState>>;

/** What y-tiptap's sync plugin sets on the transactions it makes. */
export interface SyncMeta {
  isChangeOrigin?: boolean;
  /** Yjs's undo manager made the change: a live note's undo or redo. */
  isUndoRedoOperation?: boolean;
}

type PluginStates = Partial<Record<string, unknown>>;

/** What y-tiptap's sync plugin set on the transaction, if it made it. */
export function syncMeta(tr: Transaction): SyncMeta | undefined {
  return tr.getMeta(Y_SYNC) as SyncMeta | undefined;
}

/**
 * Whether y-tiptap's sync plugin made the transaction: a change that came
 * from the shared document (another person's edit, a live note's undo or
 * redo, the document first drawn from it), not one typed here. What
 * extension-collaboration's `isChangeOrigin` says.
 */
export function isSyncChange(tr: Transaction): boolean {
  return Boolean(tr.getMeta(Y_SYNC));
}

/**
 * Whether the transaction changed the document here, by this person's hand:
 * typing, a paste, dictation going in, a section opened, and on a live note
 * their own undo or redo (Yjs's undo manager, which y-tiptap applies as a
 * sync change). Not another person's change, nor the note first drawn from
 * the shared document. Read it on the root transaction: what a plugin
 * appends to another person's change (a repair) follows that change, and is
 * no edit of this person's either.
 */
export function isLocalEdit(tr: Transaction): boolean {
  if (!tr.docChanged) {
    return false;
  }
  const meta = syncMeta(tr);

  return !meta || meta.isUndoRedoOperation === true;
}

/** Whether the transaction is this person's undo or redo, on a live note or any other. */
export function isUndoOrRedo(tr: Transaction): boolean {
  return syncMeta(tr)?.isUndoRedoOperation === true || Boolean(tr.getMeta('history$'));
}

/** The sync plugin's state, on a live note's editor; undefined on any other. */
export function syncState(state: EditorState): SyncState | undefined {
  return (state as unknown as PluginStates)[Y_SYNC] as SyncState | undefined;
}

/** The undo plugin's state, on a live note's editor; undefined on any other. */
export function undoState(state: EditorState): UndoState | undefined {
  return (state as unknown as PluginStates)[Y_UNDO] as UndoState | undefined;
}

/** A plugin key's name: what a state or a transaction's meta is stored under. */
export function pluginKeyName(key: unknown): string {
  return typeof key === 'string' ? key : String((key as { key?: unknown } | null)?.key);
}

/** Null when the keys a live note's editor uses are the ones read here; else what they are. */
export function describeKeyDrift(sync: string, undo: string): string | null {
  return sync === Y_SYNC && undo === Y_UNDO
    ? null
    : `y-tiptap's plugin keys are ${sync} and ${undo}, not ${Y_SYNC} and ${Y_UNDO}`;
}
