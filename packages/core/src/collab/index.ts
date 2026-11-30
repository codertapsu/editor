/**
 * `@codertapsu/editor-core/collab`: Y.Doc helpers, kept apart from the main
 * entry so that readers and renderers never load yjs or y-tiptap.
 *
 * - The legacy (Yoopta) Y.Doc, read as a Yoopta value for yooptaToDoc.
 * - The zdoc Y.Doc: seed, read, and the schema version stamped in `zmeta`.
 */
export { LEGACY_ROOTS, yooptaFromYDoc } from './legacy.js';
export {
  ZDOC_FRAGMENT,
  ZMETA_MAP,
  hasZdoc,
  readYDoc,
  seedUpdate,
  seedYDoc,
  zdocSchemaOf,
  type ReadYDoc,
} from './zdoc.js';
