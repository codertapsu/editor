/**
 * What a chip can point at in the host's app, each through a provider of its
 * own (EditorHost.references): a task, listed after "#", or a note, after "[[".
 */
export type ReferenceKind = 'task' | 'note';
