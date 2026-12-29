import type { LinkPreviews } from '@codertapsu/editor-render';

import type { CodeFormatter } from './code-formatter.model.js';
import type { CommentsProvider } from './comments-provider.model.js';
import type { EditorAi } from './editor-ai.model.js';
import type { EditorI18n } from './editor-i18n.model.js';
import type { EditorMarkdown } from './editor-markdown.model.js';
import type { EditorPrint } from './editor-print.model.js';
import type { EditorStorage } from './editor-storage.model.js';
import type { EditorTemplates } from './editor-templates.model.js';
import type { EditorTextFile } from './editor-text-file.model.js';
import type { HistoryProvider } from './history-provider.model.js';
import type { ImagePolicy } from './image-policy.model.js';
import type { ReferenceKind } from './reference-kind.model.js';
import type { ReferenceProvider } from './reference-provider.model.js';
import type { TodoAction } from './todo-action.model.js';
import type { UploadOptions } from './upload-options.model.js';
import type { VoiceNotes } from './voice-notes.model.js';

/**
 * What the page around the editor lends it (EditorHostProvider). All of it
 * is optional: an editor without a host still works, in English, taking no
 * files, and with no recent emoji.
 */
export interface EditorHost {
  i18n?: EditorI18n;
  /**
   * Uploads a file and resolves to the address the document stores for it.
   * With the file come what it goes in as, a signal that aborts it, and a
   * way to report how far it has got (UploadOptions); a host that takes the
   * file alone still works.
   *
   * Without it the editor takes no files, since it keeps none it cannot
   * send: it offers nothing to pick one from the device with (no picture,
   * video, file or image slider in the "+" sheet or the "/" menu, no
   * Replace, no picture to add to a slider or change in it), and leaves
   * files pasted or dropped on it to the page. Read as each file goes, and
   * as each of those is drawn.
   */
  upload?: (file: File, options: UploadOptions) => Promise<string>;
  /**
   * How a picture is made smaller before it uploads, and the location saved
   * in it taken out (ImagePolicy): on by default, with ImagePolicy's
   * defaults, for every picture put in as one, and the location taken out
   * of a picture sent as a file too; `false` sends each one as it was
   * picked, its location included. Read as each picture goes.
   */
  imagePolicy?: ImagePolicy | false;
  /**
   * The largest file an upload takes, in bytes: read as each file goes. A
   * picture is measured once it was made smaller (`imagePolicy`), so a 12 MB
   * photo that becomes 1.5 MB goes in under a 2 MB limit.
   */
  maxFileSize?: () => number;
  /**
   * What the file picker offers, as `accept` takes it (MIME types or
   * extensions): read when it opens. Without it, or empty, any file.
   */
  acceptedFileTypes?: () => readonly string[];
  /**
   * Voice notes: with it, and with `upload`, "+" and "/" offer to record one
   * where the browser has a microphone to ask for, on the surfaces that take
   * files. A recording goes in as a file block, AAC in an MP4 where the
   * browser can write one, else Opus, and plays where it is, in the editor
   * and in the read view. An empty object takes the defaults (VoiceNotes).
   * Without it, nothing of it shows.
   */
  voiceNotes?: VoiceNotes;
  /**
   * Where the recent emoji, the drafts (RichEditorProps.draft) and the place
   * each video and sound file was stopped at are kept, device-local. The
   * editor uses nothing else: without it, none of them is kept.
   */
  storage?: EditorStorage;
  /**
   * Opens a link, or a file to download as `fileName`, the way the page
   * does. Without it a link opens in a new tab.
   */
  openUrl?: (url: string, kind: 'link' | 'file', fileName?: string) => void;
  /**
   * What the page at an address says of itself (its title, a few words, a
   * picture): with it, a link that stands alone on its line as its own
   * address shows a card under it, on every surface; given words of its own,
   * or in a sentence, in a list or a table, it is a link. Nothing of the card
   * is stored. Never asked for an address that seems to carry a secret or to
   * do something as it is opened (LinkPreviews says more). The read view
   * draws the same cards from the same function (editor-render's
   * enhanceRichContent). Without it, a link is a link.
   */
  linkPreview?: LinkPreviews;
  /**
   * Formats a code block's code for its Beautify button. Without it, code
   * blocks have no Beautify. `prettierFormatter`, from
   * `@codertapsu/editor-react/prettier`, formats with Prettier, which the app
   * then installs.
   */
  codeFormatter?: CodeFormatter;
  /**
   * The versions the host keeps of the note being edited: with it, a note's
   * More options offer Version history, to look through them, restore one,
   * and save one by hand. Without it, nothing shows.
   */
  history?: HistoryProvider;
  /**
   * The comments on the note's passages, kept by the host: with it, what
   * somebody commented on is marked in a note's text, the toolbar comments on
   * the words selected, and the threads are listed beside a wide editor, or in
   * a sheet. Nothing of a comment is in the document, so that somebody who may
   * only read it can comment too: for a page that shows them the read view,
   * `mountComments` (`@codertapsu/editor-react/comments`) does the same there.
   * Lend the same object for as long as the note is open. Without it, nothing
   * shows.
   */
  comments?: CommentsProvider;
  /**
   * The document's name now, where the page keeps one of its own beside the
   * text (a note's title): a heading over the text on paper, and the name a
   * PDF is saved under. Asked each time it is needed; nothing, or blanks, and
   * there is none.
   */
  title?: () => string | null | undefined;
  /**
   * Lends the browser's print: More options on a note offers "Print or save
   * as PDF", and the handle's `print` does the same from the host's own menu.
   * Leave it out where the page cannot print, as in the web view of a
   * messenger's mini app, where `window.print` may be there and do nothing.
   */
  print?: EditorPrint;
  /**
   * editor-core's Markdown entry, which the editor loads the first time it
   * needs it: lend a function that imports `@codertapsu/editor-core/markdown`
   * with import(), with marked installed (the README shows one). With it,
   * text pasted that looks like Markdown takes its structure (headings,
   * lists, tables and the rest), as a step of its own that Undo takes back
   * to the text as pasted, and a note's More options offer Copy as
   * Markdown, and Download as Markdown with a mouse, or Share as Markdown
   * by touch. Without it, nothing of Markdown shows, and a paste goes in as
   * it always has. The editor never imports the entry itself, whose marked
   * an app without Markdown would otherwise need to build.
   */
  markdown?: () => Promise<EditorMarkdown>;
  /**
   * AI help (EditorAi): with it, and with `markdown`, since the input and the
   * answer are Markdown, the editor offers AI help on the selection, or on
   * the whole note: a ✨ button in the toolbar's text row, on every surface,
   * and on a note with a mouse in the toolbar over the selection and in the
   * "/" menu. Its sheet shows what would be sent and sends nothing before an
   * action is chosen. Without either, nothing of AI help shows. Lend the same
   * object for as long as nothing changed: once its `run` says AI help is
   * off (AiRunError's `off`), the editor takes its entries away as the sheet
   * closes, for as long as it is lent that object, and another brings them
   * back.
   */
  ai?: EditorAi;
  /**
   * Saves or shares a file the editor made (a note as Markdown, from More
   * options), the way the app does: for a shell that cannot save a file a
   * page makes. It resolves once the file is on its way, and rejects if it
   * cannot be: with an AbortError when the person cancelled, which the
   * editor lets be, else the editor says it failed. Without it, the editor
   * downloads the file itself with a mouse, and by touch shares it through
   * the system's share sheet where there is one, else copies its text.
   */
  saveFile?: (file: EditorTextFile) => Promise<void>;
  /**
   * Where chips of each kind come from: "#" lists tasks and "[[" notes, each
   * through its provider's search, and a chip shows what its provider's
   * resolve says now. A link to one of its items, pasted alone, becomes its
   * chip where the provider's parseUrl knows the address. Where resolve knows
   * a picture of the target, a drawing's say, a chip that stands alone on its
   * line has it underneath. A kind without a
   * provider has no trigger and no entry in the "+" sheet or the "/" menu;
   * its stored chips still show.
   */
  references?: Partial<Record<ReferenceKind, ReferenceProvider>>;
  /**
   * Opens what a chip points at, the way the page does (a task's page, a
   * note, a person's profile): its stored kind ('task', 'note' or 'user')
   * and id, at most 128 characters. A chip of another kind, or with a longer
   * id, has no Open. Both come from the document, which whoever may write it
   * wrote: check them, and encode the id, before they go into an address.
   * Without it, a chip has no Open.
   */
  openReference?: (reference: { kind: string; id: string }) => void;
  /**
   * What the host does with a to-do, each a button with its own label (a
   * task made of it, a reminder): offered while the editor takes edits and
   * the caret is in a to-do item, right after Italic in the dock, and on a
   * note with a mouse over a selection within one. Each runs inside
   * the tap, with the to-do's own line as text, its chips and whether it is
   * ticked; a chip it gives back goes at the end of that line, as one step
   * of Undo. Without it, or empty, no to-do shows any.
   */
  todoActions?: readonly TodoAction[];
  /**
   * The templates the host offers: with them, the "+" sheet offers
   * Templates and a note's "/" menu Template, on the surfaces that offer
   * them (a note, a description), while the editor takes edits. The one
   * picked goes in where "+" or "/" was opened, as one step that Undo takes
   * back whole. A template written in Markdown needs the host's Markdown
   * (`markdown`), and is left out without it. Without them, nothing shows.
   */
  templates?: EditorTemplates;
}
