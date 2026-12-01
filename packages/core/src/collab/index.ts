/**
 * `@codertapsu/editor-core/collab`: Y.Doc helpers, kept apart from the main
 * entry so that readers and renderers never load yjs or y-tiptap.
 *
 * - The legacy (Yoopta) Y.Doc, read as a Yoopta value for yooptaToDoc.
 * - The zdoc Y.Doc: seed, read, the schema stamp and epoch in `zmeta`, and
 *   raising the stamp when a change needs a newer schema.
 */
export { LEGACY_ROOTS, yooptaFromYDoc } from './legacy.js';
export {
  ZDOC_FRAGMENT,
  ZMETA_MAP,
  hasZdoc,
  raiseZdocSchema,
  readYDoc,
  seedUpdate,
  seedYDoc,
  watchZdocSchema,
  zdocEpochOf,
  zdocSchemaOf,
  type ReadYDoc,
} from './zdoc.js';
