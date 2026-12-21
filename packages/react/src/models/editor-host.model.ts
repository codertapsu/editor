import type { CodeFormatter } from './code-formatter.model.js';
import type { EditorI18n } from './editor-i18n.model.js';
import type { EditorStorage } from './editor-storage.model.js';
import type { HistoryProvider } from './history-provider.model.js';

/**
 * What the page around the editor lends it (EditorHostProvider). All of it
 * is optional: an editor without a host still works, in English, with
 * uploads kept as local previews and no recent emoji.
 */
export interface EditorHost {
  i18n?: EditorI18n;
  /**
   * Uploads a picked file and resolves to the address the document stores.
   * Without it a file goes in as a local preview, which dies with the page.
   */
  upload?: (file: File) => Promise<string>;
  /** The largest file an upload takes, in bytes: read when a file is picked. */
  maxFileSize?: () => number;
  /**
   * What the file picker offers, as `accept` takes it (MIME types or
   * extensions): read when it opens. Without it, or empty, any file.
   */
  acceptedFileTypes?: () => readonly string[];
  /**
   * Where the recent emoji and the drafts (RichEditorProps.draft) are kept,
   * device-local. The editor uses nothing else: without it, neither is kept.
   */
  storage?: EditorStorage;
  /**
   * Opens a link, or a file to download as `fileName`, the way the page
   * does. Without it a link opens in a new tab.
   */
  openUrl?: (url: string, kind: 'link' | 'file', fileName?: string) => void;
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
}
