// The rich editor's types, one per file, re-exported from here so callers keep
// a single import. Not EditorCollaboration: it names yjs's types, and yjs is an
// optional peer, so it stays in the collab entry's declarations alone.
export type { AiAction } from './models/ai-action.model.js';
export type { AiErrorKind } from './models/ai-error-kind.model.js';
export type { AiRequest } from './models/ai-request.model.js';
export type { CommentsProvider } from './models/comments-provider.model.js';
export type { CommentThread } from './models/comment-thread.model.js';
export type { EditorAi } from './models/editor-ai.model.js';
export type { EditorHost } from './models/editor-host.model.js';
export type { EditorI18n } from './models/editor-i18n.model.js';
export type { EditorMarkdown } from './models/editor-markdown.model.js';
export type { EditorPrint } from './models/editor-print.model.js';
export type { EditorStorage } from './models/editor-storage.model.js';
export type { EditorTemplate } from './models/editor-template.model.js';
export type { EditorTemplates } from './models/editor-templates.model.js';
export type { EditorTextFile } from './models/editor-text-file.model.js';
export type { HistoryEntry } from './models/history-entry.model.js';
export type { HistoryProvider } from './models/history-provider.model.js';
export type { HistoryReason } from './models/history-reason.model.js';
export type { MentionCandidate } from './models/mention-candidate.model.js';
export type { MentionSource } from './models/mention-source.model.js';
export type { RichEditorHandle } from './models/rich-editor-handle.model.js';
export type { RichEditorInsertResult } from './models/rich-editor-insert-result.model.js';
export type { RichEditorProfile } from './models/rich-editor-profile.model.js';
