/**
 * Version of the document schema, stamped on every stored document (the zdoc
 * envelope, the collaboration doc's metadata and the HTML root) so a reader
 * can tell whether it understands what it is holding.
 *
 * ADDITIVE ONLY. Adding a node, mark or attribute bumps this number; renaming
 * or removing one is forbidden. The Yjs binding deletes shared content its
 * schema cannot build — and that deletion syncs to every collaborator — so a
 * client must never meet a document written by a schema it only half knows.
 * An older client opens a newer document read-only instead.
 */
export const SCHEMA_VERSION = 1;
