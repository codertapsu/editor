import type { AnyExtension, JSONContent } from '@tiptap/core';
import type { ErrorInfo } from 'react';

import type { EditorDraft } from './editor-draft.model.js';
import type { EditorHost } from './editor-host.model.js';
import type { MentionSource } from './mention-source.model.js';
import type { RichEditorHandle } from './rich-editor-handle.model.js';
import type { RichEditorProfile } from './rich-editor-profile.model.js';

/** What RichEditor and mountEditor take. All of it is optional. */
export interface RichEditorProps {
  /**
   * The stored value to start from, in any shape readEditorValue reads: a zdoc
   * document or envelope, the editor's HTML, Yoopta HTML or JSON, plain HTML,
   * plain text. Read once, when the editor is built; to replace the document
   * later, use the handle's setContent. Ignored with `collaboration`.
   */
  defaultValue?: unknown;
  /**
   * The document after each change. writeEditorValue(doc, ceiling) turns it
   * into the value to store.
   */
  onChange?: (doc: JSONContent) => void;
  /**
   * What the editor offers. 'comment' and 'description' are composers: text,
   * headings, lists, quotes, code, media and mentions. 'note' adds tables,
   * callouts, sections, embeds, colors and the schema 2 blocks, and on desktop
   * the "/" menu and the bubble toolbar. Every profile shows every block a
   * document already holds. Default 'note'.
   */
  profile?: RichEditorProfile;
  /**
   * What the page lends the editor: uploads, storage, how links open, the
   * reader's language. Keep it the same object for the editor's life: some of
   * it is read once, when the editor is built. Without it, an
   * EditorHostProvider around the editor lends one, else the editor works on
   * its own, in English.
   */
  host?: EditorHost;
  /** Whom "@" lists. Read each time the list opens. */
  mentions?: MentionSource;
  /**
   * The newest schema the editor may write, read on every paste and change:
   * 1 keeps every schema 2 block and attribute out, for readers that know only
   * schema 1. Default: the newest editor-core knows (SCHEMA_VERSION).
   */
  schemaCeiling?: () => number;
  /**
   * Edit a shared document instead: the extensions collaborationExtensions
   * (from @codertapsu/editor-react/collab) builds. The document then comes
   * from the Y.Doc, and Yjs owns undo. Fixed for the editor's life.
   */
  collaboration?: AnyExtension[];
  readOnly?: boolean;
  /** False holds editing back without the read-only look: before a shared document's first sync, say. */
  ready?: boolean;
  /**
   * Keeps what is typed on this device until it is sent, through the host's
   * storage, so a reload or a WebView closed in the background loses
   * nothing. Each change is saved once typing pauses, 1.5 seconds after it
   * was made at the latest, and at once when the page hides or the editor is
   * taken out. The draft comes back the first time the editor takes edits
   * (after `ready`, so a value the host loads first is in by then):
   * - an editor that holds nothing takes it back at once, with a notice to
   *   discard it, until the next change;
   * - one that holds other words offers it above the text, Restore or
   *   Discard, until the offer is answered.
   *
   * Call the handle's clearDraft() once what was typed is sent or saved, or
   * discardDraft() when the editor may be gone by then. Read once, when the
   * editor is built: to write another item, mount a new editor. Ignored with
   * `collaboration`, and without a host storage.
   */
  draft?: EditorDraft;
  /**
   * A soft limit on the text's characters, on any profile, counted as
   * editor-core's docStats counts them:
   * - as a reader counts them, spaces included: a letter with its accents,
   *   or an emoji with its modifiers, is one;
   * - each text block is one line, trimmed at both ends, so spaces at the
   *   end of a line and empty blocks count nothing;
   * - each break between two lines is one ("a", Enter, "b" is 3), as is a
   *   hard break inside a line;
   * - a chip counts as editor-core's chipAsText says it: a person as "@" and
   *   the name, a task or a note as its title, a day as its label;
   * - code blocks, table cells, hidden tabs, closed sections and every slide
   *   count; images, videos, files and embeds do not.
   *
   * From 80% of it a counter shows at the foot of the editor's frame,
   * "1,950/2,000"; over it, how far over, "−35", in the error colour. It
   * never cuts or blocks typing: the host decides what follows (it may hold
   * its Send button back), following the count with onCharacterCountChange
   * and reading it at once with the handle's characterCount(). Ignored
   * unless a positive number.
   */
  characterLimit?: number;
  placeholder?: string;
  /** The textbox's accessible name; without one, the placeholder, then "Content". */
  ariaLabel?: string;
  /** Takes focus once it can be typed in, unless the person is in another field of the page's by then. */
  autoFocus?: boolean;
  /** Classes for the element the editor is drawn in, besides `zre-host`. */
  className?: string;
  /** The editor's handle once it is built; null once it is gone. */
  onReady?: (handle: RichEditorHandle | null) => void;
  onFocusChange?: (focused: boolean) => void;
  /**
   * The page's bottom bar should make way: on a phone while the dock is up,
   * and anywhere while someone types with the on-screen keyboard up.
   */
  onEditingChange?: (editing: boolean) => void;
  /** This person changed the document here; never for another person's change. */
  onLocalEdit?: () => void;
  /**
   * The characters as characterLimit counts them: once as the editor opens,
   * then each time the number changes, at most every 250 ms while the text
   * changes, so that following it costs typing nothing. On any profile, with
   * or without a limit: to hold a Send button back, say. The handle's
   * characterCount() gives the number at once, for the moment of sending.
   */
  onCharacterCountChange?: (count: number) => void;
  /**
   * How many files are on their way into the document, each counted from
   * the moment its place is held, before its card shows, until it is in,
   * called off, removed or refused: a failed one too, as it waits for Retry
   * or Remove; and a replacement, and an image slider's new pictures, each
   * until it is in, or not. `failed` is how many of them failed and wait so.
   * Told each time either number changes, so that a host can hold its Save
   * back meanwhile, since what it would save misses them, and say what to
   * do once only failed ones are left, which no waiting brings in; the
   * handle's pendingUploads() gives the count at once. Taking the editor
   * out ends them all: told 0 and 0 if there were any.
   */
  onPendingUploadsChange?: (count: number, failed: number) => void;
  /** A shared document did not fit the schema (a newer app wrote it): stop writing to it. */
  onContentError?: (disableCollaboration: () => void) => void;
  /**
   * The editor broke while drawing. It shows a notice with a Retry button in
   * its place, which builds it anew from the last document it reported.
   */
  onError?: (error: unknown, info: ErrorInfo) => void;
}
