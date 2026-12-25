export {
  SCHEMA_ADDITIONS,
  SCHEMA_VERSION,
  attributeSchema,
  introducedIn,
  requiredSchema,
  type SchemaAdditions,
} from './schema/version.js';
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
  MEDIA_ALIGNS,
  Mention,
  VideoNode,
  calloutVariant,
  imageRadius,
  mediaAlign,
  type CalloutVariant,
  type MediaAlign,
} from './schema/nodes.js';
export { Indent, MAX_INDENT, clampIndent } from './schema/attributes.js';
export { isChosenTextColor, PALETTE, PALETTE_COLORS, paletteToken, type PaletteToken } from './schema/palette.js';
export {
  DIVIDER_VARIANTS,
  DividerStyle,
  dividerColor,
  dividerVariant,
  type DividerVariant,
} from './schema/divider-style.js';
export {
  CELL_VERTICAL_ALIGNS,
  TablePresentation,
  cellVerticalAlign,
  type CellVerticalAlign,
} from './schema/table-presentation.js';
export {
  CAROUSEL_ASPECTS,
  Carousel,
  Step,
  StepTitle,
  Steps,
  Tab,
  TabTitle,
  TableOfContents,
  Tabs,
  carouselAspect,
  tocDepth,
  type CarouselAspect,
} from './schema/blocks.js';
export {
  EMBED_ID_MAX,
  EMBED_PROVIDERS,
  embedFrame,
  embedFramePolicy,
  embedSrc,
  isEmbedId,
  isEmbedProvider,
  parseEmbedUrl,
  type EmbedFrame,
  type EmbedFramePolicy,
  type EmbedLink,
  type EmbedProvider,
} from './schema/embeds.js';
export { linkHref, safeColor, safeHref, safeMediaSrc } from './safety.js';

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

export { yooptaToDoc, type ConversionReport, type YooptaConversion } from './convert/yoopta-json.js';
export { MAX_NESTING, toValidDoc, type ValidDoc } from './convert/sanitize.js';
export { NODE_LOWERINGS, lowerDoc, type Lowering } from './convert/lower.js';
export { htmlToDoc, textToDoc, yooptaFromHtml, type HtmlImportOptions, type HtmlParser } from './convert/html.js';
export { contentToDoc, type ContentConversion, type ContentSource } from './convert/content.js';
export { docToYoopta, type DocToYooptaOptions, type YooptaBlock } from './convert/pm-to-yoopta.js';

export { docToHtml, type HtmlOptions, type RenderableDoc } from './render/html.js';
export { docToText } from './render/text.js';
export { chipAsText, isReferenceKind, REFERENCE_KINDS, type ReferenceKind } from './render/chip-text.js';
export { docMentionIds, docMentions, type DocMention } from './render/mentions.js';
export { docTodos, type DocTodo } from './render/todos.js';

export { docStats, textStats, type TextStats } from './text/stats.js';
export { findAll, foldText, type FindOptions, type FoldedText, type TextMatch } from './text/fold.js';
// parseDateQuery is in an entry of its own, `@codertapsu/editor-core/date-query`.
export { dateChipLabel, formatDateLabel, isIsoDate, isOverdue, type DateOptions } from './dates.js';
