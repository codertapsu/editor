export { SCHEMA_VERSION } from './schema/version.js';
export {
  createSchemaExtensions,
  getEditorSchema,
  getSchemaExtensions,
  type SchemaExtensionOptions,
} from './schema/extensions.js';
export {
  CALLOUT_VARIANTS,
  Callout,
  EmbedNode,
  FileNode,
  IMAGE_FITS,
  ImageNode,
  Mention,
  VideoNode,
  calloutVariant,
  type CalloutVariant,
} from './schema/nodes.js';
export { Indent, MAX_INDENT, clampIndent } from './schema/attributes.js';
export { EMBED_PROVIDERS, embedSrc, isEmbedId, isEmbedProvider, type EmbedProvider } from './schema/embeds.js';
export { safeColor, safeHref, safeMediaSrc } from './safety.js';

export { EDITOR_PROFILES, type EditorProfile, type ProfileCapabilities } from './profiles.js';
export {
  ENVELOPE_VERSION,
  ZDOC_FORMAT,
  createEnvelope,
  detectFormat,
  isZdocEnvelope,
  type ContentFormat,
  type ZdocEnvelope,
} from './envelope.js';
