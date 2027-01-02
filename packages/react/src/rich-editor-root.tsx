import {
  createSchemaExtensions,
  EDITOR_PROFILES,
  parseEmbedUrl,
  type ProfileCapabilities,
  safeMediaSrc,
} from '@codertapsu/editor-core';
import {
  type AnyExtension,
  type ChainedCommands,
  createNodeFromContent,
  type Editor as CoreEditor,
  isiOS,
  type JSONContent,
  type Range,
} from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { deleteSelection } from '@tiptap/pm/commands';
import type { Transaction } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState, type UseEditorOptions } from '@tiptap/react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { richContentTexts } from '@codertapsu/editor-render';
import { AddButtons } from './editor/add-buttons.js';
import { withAudioPlayer } from './editor/audio-file-view.js';
import { CodeHighlight } from './editor/code-highlight.js';
import { deleting, selectedDeleted, slideDeleted, undoOffer } from './editor/deleted.js';
import { withDetailsToggle } from './editor/details-view.js';
import { contentsState, MAX_CONTENTS_TITLE, setContentsAttrs } from './editor/contents.js';
import { withContentsView } from './editor/contents-view.js';
import { setDividerAttrs } from './editor/divider.js';
import { withoutGapCursor } from './editor/no-gap-cursor.js';
import { isLocalEdit } from './editor/y-keys.js';
import { PROFILE_TOOLS } from './editor/profile-tools.js';
import type {} from './editor/commands.js';
import { BubbleToolbar } from './desktop/bubble-toolbar.js';
import { withEmbedFacade } from './editor/embed-facade.js';
import { formatFileSize } from './editor/file-size.js';
import { Find, FIND_KEY } from './editor/find.js';
import { FocusAlone } from './editor/focus-alone.js';
import { languageChanged } from './editor/language.js';
import { MediaDrop, refuseFiles } from './editor/media-drop.js';
import { withSliderView } from './editor/slider-view.js';
import { rememberEmoji } from './editor/emoji-recents.js';
import { createEmojiSuggestion } from './editor/emoji-suggestion.js';
import {
  canLink,
  insertLink,
  LinkShortcut,
  linkTarget,
  normalizeHref,
  removeLink,
  setLinkHref,
} from './editor/link.js';
import { downloadName, MEDIA_WIDTHS, mediaRatio, selectedMedia, setMediaAttrs, sizeAttrs } from './editor/media.js';
import { BlockMoves } from './editor/blocks.js';
import { LeaveBlock } from './editor/leave-block.js';
import { MarkdownPaste, type PastedMarkdown } from './editor/markdown-paste.js';
import { withoutPageColors } from './editor/pasted-colors.js';
import { KeepSelectedMedia } from './editor/media-keep.js';
import { SelectMediaOnTap } from './editor/media-select.js';
import { withMediaView } from './editor/media-view.js';
import { createMentionSuggestion } from './editor/mention-suggestion.js';
import { PictureViewer, viewPicture } from './editor/picture-viewer.js';
import { NativeFormatInput } from './editor/native-format-input.js';
import { pageScrolls } from './editor/page-scrolls.js';
import { chipKit } from './editor/references.js';
import { insertableContent, SAFE_INSERT } from './editor/safe-insert.js';
import { putWhole, WholePaste } from './editor/put-whole.js';
import { SCHEMA_LOAD, SchemaCeiling } from './editor/schema-ceiling.js';
import { slashItems } from './editor/slash-items.js';
import { StepKeys } from './editor/steps.js';
import { CarouselKeys, CarouselView, deleteSlide, selectSlide, slideAt, slideIn } from './editor/carousel.js';
import { insertBlock } from './editor/insert-block.js';
import { IntoBlockKeys } from './editor/into-block.js';
import { placeholders } from './editor/placeholders.js';
import { SHORTCUTS_KEY, ShortcutsKey } from './editor/shortcut-keys.js';
import { TabKeys, TabsView } from './editor/tabs.js';
import { createSlashSuggestion, type SlashLater } from './editor/slash-suggestion.js';
import {
  createSuggestionMenu,
  loadSuggestionList,
  markSuggestionListDrawn,
  SUGGESTION_CLOSED,
  suggestionOptionId,
} from './editor/suggestion-menu.js';
import { addLastColumn, addLastRow, insertNewTable, tableStateAt } from './editor/table.js';
import {
  cellToActOn,
  closeTableSheet,
  openTableSheet,
  selectCell,
  TableControls,
  tableSheetCell,
} from './editor/table-controls.js';
import { runOnTable, TableRepairFirst, withTableRepair } from './editor/table-repair.js';
import { withTableView } from './editor/table-view.js';
import { withTaskItemName } from './editor/task-item-name.js';
import { TaskToggleWithoutFocus } from './editor/task-toggle.js';
import { CommentLayer } from './editor/comment-layer.js';
import { LinkCards } from './editor/link-cards.js';
import { UploadCards } from './editor/upload-cards.js';
import { findAgain, trackChanges, type TrackedChanges } from './editor/track-changes.js';
import { AltTextSheet } from './mobile/alt-text-sheet.js';
import { CodeLanguageSheet } from './mobile/code-language-sheet.js';
import { ColorSheet } from './mobile/color-sheet.js';
import { EmojiSheet } from './mobile/emoji-sheet.js';
import { InsertSheet, insertItems, type ReferenceEntry } from './mobile/insert-sheet.js';
import { TableSheet } from './mobile/table-sheet.js';
import { TextFieldSheet } from './mobile/text-field-sheet.js';
import { deletedWords, UndoBar, UndoButton } from './mobile/undo-notice.js';
import { DOCK_HEIGHT, type DockPlacement, KeyboardDock } from './mobile/keyboard-dock.js';
import { LinkSheet, type LinkSheetRequest } from './mobile/link-sheet.js';
import { DraftOfferBar } from './mobile/draft-offer.js';
import { MoreSheet } from './mobile/more-sheet.js';
import type { TableSize } from './mobile/table-size-picker.js';
import type { CodeFormatResult } from './models/code-format-result.model.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { EditorDraft } from './models/editor-draft.model.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { InsertPlace } from './models/insert-place.model.js';
import type { MoreItem } from './models/more-item.model.js';
import type { NoticeAction } from './models/notice-action.model.js';
import type { SlashItem } from './models/slash-item.model.js';
import type { SliderViewOptions } from './models/slider-view-options.model.js';
import type { TableAction } from './models/table-action.model.js';
import type { TableViewOptions } from './models/table-view-options.model.js';
import type { MediaSizeChoice } from './mobile/media-row.js';
import type { SuggestionList } from './mobile/suggestion-list.js';
import { useViewportMetrics } from './mobile/use-viewport.js';
import { DEFAULT_MAX_FILE_SIZE, useEditorHost } from './editor-host.js';
import { useEditorI18n } from './rich-editor-i18n.js';
import { useAi } from './use-ai.js';
import { useBlockHandle } from './use-block-handle.js';
import { useSpeechToText } from './use-speech-to-text.js';
import { type Opener, openerOf, useVersionHistory } from './use-version-history.js';
import { prepareVoiceSheet, useVoiceNotes } from './use-voice-notes.js';
import { openPreviewLink } from './open-preview-link.js';
import type { MentionCandidate, MentionSource, RichEditorHandle, RichEditorProfile } from './rich-editor.models.js';
import { atSchema, readEditorValue } from './rich-editor-value.js';
import { SearchFailed } from './search-failed.js';
import { focusFree, inField } from './focus-free.js';
import { useComments } from './use-comments.js';
import { useFind } from './use-find.js';
import { useDraft } from './use-draft.js';
import { useMarkdown } from './use-markdown.js';
import { type EditedPicture, usePictureEdit } from './use-picture-edit.js';
import { useOutline } from './use-outline.js';
import { usePrint } from './use-print.js';
import { prepareChipFlows, useReferences } from './use-references.js';
import { useShortcuts } from './use-shortcuts.js';
import { useCounts } from './use-counts.js';
import { type SentFile, useUploads } from './use-uploads.js';
import { useTodoActions } from './use-todo-actions.js';
import { useTemplates } from './use-templates.js';

export interface RichEditorRootProps {
  /** The stored value to start from: any shape readEditorValue accepts. */
  initialValue: unknown;
  placeholder: string;
  /** The textbox's accessible name; without one, the placeholder, then "Content". */
  ariaLabel: string;
  readOnly: boolean;
  autoFocus: boolean;
  profile: RichEditorProfile;
  getMentionResource: () => MentionSource | undefined;
  onChange: (doc: JSONContent) => void;
  /**
   * This person changed the document here (isLocalEdit): typing, a paste,
   * dictation going in, a section opened, and on a live note their own undo
   * or redo. On each such change; never for another person's change, nor for
   * the note drawn from the shared document.
   */
  onLocalEdit?: () => void;
  onFocusChange: (focused: boolean) => void;
  /**
   * The app's bottom bar should make way. On a phone, while the dock is up:
   * over the keyboard, or with the keyboard down while a block is selected
   * whole (the editor sent the keyboard away). Anywhere, while someone types
   * with the on-screen keyboard up (a composer in a dialog docks inline).
   * Not the same as focus: Back on Android closes the keyboard and leaves the
   * editor focused, and with a text caret the dock goes then. Reported false
   * on unmount.
   */
  onEditingChange: (editing: boolean) => void;
  onReady: (handle: RichEditorHandle | null) => void;
  /**
   * Bound to a shared Y.Doc instead (notes): the extensions that bind it
   * (collaborationExtensions: the binding, its caret). The document then
   * comes from the Y.Doc, not from `initialValue`, and Yjs owns undo. Fixed
   * for the editor's lifetime.
   */
  collaboration?: AnyExtension[];
  /** False holds editing back without read-only styling: before first sync, or in a viewer's mode. */
  ready?: boolean;
  /**
   * Where what is typed is kept on this device until it is sent
   * (RichEditorProps.draft), through the host's storage. Read once, when the
   * editor is built; ignored with `collaboration`.
   */
  draft?: EditorDraft;
  /**
   * A soft limit on the characters (RichEditorProps.characterLimit), counted
   * as editor-core's docStats counts them: a counter at the foot of the
   * frame from 80% of it, which never cuts or blocks the text. Ignored
   * unless it is a positive number.
   */
  characterLimit?: number;
  /**
   * The host follows the characters (RichEditorProps.onCharacterCountChange):
   * told as the editor opens, then each time the number changes, at most
   * every COUNTS_DELAY_MS while the text changes. Nothing is counted for it
   * while it is not given.
   */
  onCharacterCountChange?: (count: number) => void;
  /**
   * The host follows the files on their way (RichEditorProps.onPendingUploadsChange):
   * told each time their number changes, or how many of them failed.
   */
  onPendingUploadsChange?: (count: number, failed: number) => void;
  /** The document did not fit the schema (a newer app wrote it): the editor must stop writing. */
  onContentError?: (disableCollaboration: () => void) => void;
  /**
   * The newest schema this editor may write now, read on every paste and
   * change (SchemaCeiling): the host's, 1 or 2, and a live note's room never
   * lowers it below its own stamp.
   */
  allowedSchema: () => number;
}

type Media = 'image' | 'video' | 'file';

/**
 * Where a picked file goes: an insert (the "+" sheet's place, a picture in
 * a new carousel with `into`), the media it replaces, or a carousel's new
 * slide: after `anchor`, at `index` of the carousel at `carouselPos`, each
 * followed through `changes` from the moment its picker opened.
 */
type PickTarget =
  | { kind: 'insert'; into?: 'carousel' }
  // `edited`: the same picture, cropped or drawn on, which keeps its description.
  | { kind: 'replace'; pos: number; src: unknown; edited?: boolean }
  | { kind: 'slide'; carouselPos: number; index: number; anchor: ProseMirrorNode; changes: TrackedChanges };

/**
 * Where an insert lands: the point the "+" sheet was opened at (`text` empty),
 * or the "/query" typed for it, which it replaces if that is still there as
 * typed.
 */
interface InsertTarget {
  from: number;
  to: number;
  text: string;
}

/**
 * What the "+" sheet and the "/" menu may insert with `host`: the profile's
 * blocks, but no picture, video, file or image slider without the host's
 * upload service (EditorHost.upload), since each starts with a file picked
 * on the device, and the editor takes no file it cannot send.
 */
function insertableWith(capabilities: Readonly<ProfileCapabilities>, host: EditorHost): Readonly<ProfileCapabilities> {
  return host.upload ? capabilities : { ...capabilities, media: false };
}

const NOTICE_MS = 6000;
// A notice with a button stays longer: long enough to reach for it. Undo stays in the toolbar after.
const UNDO_NOTICE_MS = 10000;

/**
 * The single-surface editor (Tiptap 3 on editor-core's schema) with the touch
 * toolbar docked on the keyboard, the suggestion list above it (@mention,
 * :emoji) and the sheets. The pieces come from editor-core's device bench,
 * where they passed on Android Chrome and in an in-app WebView.
 *
 * Only the dock, the list and the sheet re-render while typing: the editor is
 * built once and reports changes through callbacks held in refs, so neither a
 * new prop identity nor a language change rebuilds it.
 *
 * Inside a modal dialog (an `[aria-modal]` overlay such as a bottom sheet)
 * nothing is portaled out of it, where a screen reader could not follow: the
 * toolbar and the list sit inline, above and under the editor, and the sheet
 * opens in the dialog.
 */
export function RichEditorRoot(props: RichEditorRootProps) {
  const latest = useRef(props);
  latest.current = props;

  const t = useEditorI18n();
  // Read by views built once with the editor (an embed's play button): the current language.
  const translate = useRef(t);
  translate.current = t;
  const metrics = useViewportMetrics();
  // What the page lends the editor (EditorHostProvider).
  const host = useEditorHost();
  // Read by what is built once with the editor (chips, MediaDrop, an image
  // slider's bar): the host as it is now, its upload service included.
  const hostNow = useRef(host);
  hostNow.current = host;
  // Read when a file is picked: the host fills its limit in from the server.
  const maxFileSize = () => host.maxFileSize?.() ?? DEFAULT_MAX_FILE_SIZE;
  // Where the recent emoji are kept, and where each video was stopped, device-local by design
  // (emoji-recents.ts, editor-render's keepPlace).
  const [storage] = useState(() => host.storage ?? null);

  const placeholder = useRef(props.placeholder);
  placeholder.current = props.placeholder;
  const ariaLabel = useRef('');
  ariaLabel.current = props.ariaLabel || props.placeholder || t('rich-editor.content', 'Content');
  const hadFocus = useRef(false);
  const autoFocused = useRef(false);

  const listId = useId();
  const draftOfferId = useId();
  const [menu] = useState(createSuggestionMenu);
  // The list that menu draws, once its code is in (loadSuggestionList).
  const [List, setList] = useState<typeof SuggestionList | null>(null);
  const [focused, setFocused] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  // The "+" sheet opened by "/table": straight to the table's size.
  const [sheetTable, setSheetTable] = useState(false);
  // The text's colors, or (schema 2) the selected table cells' or divider's.
  const [colorSheet, setColorSheet] = useState<false | 'text' | 'cell' | 'divider'>(false);
  // Whether the color sheet brings the keyboard back: not from the table's sheet.
  const [colorsRefocus, setColorsRefocus] = useState(true);
  // The table's sheet (the "Bảng ▾" handle under a table), which works with
  // the keyboard down, and that handle, where focus goes back.
  const [tableSheet, setTableSheet] = useState(false);
  const tableHandle = useRef<HTMLElement | null>(null);
  const [languageSheet, setLanguageSheet] = useState(false);
  const [emojiSheet, setEmojiSheet] = useState(false);
  // The "⋯" sheet (More options), and what had focus as it opened: the More
  // button, reached with the keyboard, or the editor, which a press leaves it in.
  const [moreSheet, setMoreSheet] = useState(false);
  const moreOpener = useRef<Opener | null>(null);
  // The handle is built once with the editor: its openHistory calls whatever opens the sheet now.
  const openVersionHistory = useRef<() => boolean>(() => false);
  // As its openComments, and a click on a commented passage.
  const openComments = useRef<(threadId?: string) => boolean>(() => false);
  const commentPressed = useRef<(threadId: string) => void>(() => undefined);
  // As its print prints with what is lent now.
  const printNow = useRef<() => boolean>(() => false);
  // Pasted text that looks like Markdown, for use-markdown.ts: null while the host lends no Markdown.
  const markdownPaste = useRef<((paste: PastedMarkdown) => void) | null>(null);
  // "Info" from the "⋯" sheet, on touch: a note's counts (CountsSheet).
  const [infoSheet, setInfoSheet] = useState(false);
  // A picture's alt text while its sheet is open (null: it has none); undefined while closed.
  const [altSheet, setAltSheet] = useState<string | null | undefined>(undefined);
  // A table of contents' title while its sheet is open (null: it has none); undefined while closed.
  const [contentsTitle, setContentsTitle] = useState<string | null | undefined>(undefined);
  const [linkSheet, setLinkSheet] = useState<LinkSheetRequest | null>(null);
  // Mod-K is bound once, with the editor: it calls whatever opens the sheet now.
  const openLinkSheet = useRef<() => boolean>(() => false);
  // Mod-/ likewise, for the list of shortcuts.
  const openShortcuts = useRef<() => boolean>(() => false);
  // Mod-F likewise, for the find bar; false where the surface has no find.
  const openFindBar = useRef<() => boolean>(() => false);
  // "@"'s list likewise, for what the host offers once a person is in.
  const personPicked = useRef<(person: MentionCandidate) => void>(() => undefined);
  // Links open the way the host opens them (in a Mini App, through its shell).
  const [openUrl] = useState(() => host.openUrl ?? null);
  const [notice, setNoticeState] = useState<EditorNotice | null>(null);
  // Most notices are words only.
  const setNotice = useCallback(
    (text: string | null) => setNoticeState(text === null ? null : { text, undo: false }),
    [],
  );
  // The notice's button (Undo, or a NoticeAction), in the page under the
  // editor: the one a keyboard and a screen reader reach. On a phone the bar
  // at the bottom of the screen shows its twin, tap only, until focus comes
  // into the notice's row (Tab).
  const undoButton = useRef<HTMLButtonElement | null>(null);
  const [undoRowFocused, setUndoRowFocused] = useState(false);
  // A block just inserted from "+" whose row comes up once (a new table's),
  // or the chip tapped or clicked.
  const [pendingRow, setPendingRow] = useState<'table' | 'carousel' | 'chip' | null>(null);
  const pendingRowShown = useCallback(() => setPendingRow(null), []);
  // The dialog this editor sits in, if any; found once the editor is in the page.
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  // The keyboard came up during this focus; it going down again means Back.
  const [keyboardSeen, setKeyboardSeen] = useState(false);
  // The editor asks for no keyboard (inputmode="none", KeepSelectedMedia): a
  // block is selected whole (a picture, a divider), or a touch on one is
  // about to select it.
  const [noKeyboard, setNoKeyboard] = useState(false);
  const pickers = useRef<Partial<Record<Media, HTMLInputElement | null>>>({});
  // Files are dragged over the editor (MediaDrop): its root shows it.
  const [dropping, setDropping] = useState(false);
  // Whether files go in, pasted or dropped, as the profile and the host are
  // now: the profile has media, and the host an upload service to send them to.
  const filesOffered = () => EDITOR_PROFILES[latest.current.profile].media && Boolean(hostNow.current.upload);
  // Files pasted or dropped (MediaDrop, built once with the editor): what takes them now.
  const takeFiles = useRef<(files: File[], pos: number) => void>(() => undefined);
  const pickTarget = useRef<PickTarget>({ kind: 'insert' });
  const insertTarget = useRef<InsertTarget>({ from: 0, to: 0, text: '' });
  // The changes since the "+" sheet opened, typed or a collaborator's: they
  // move where it inserts. A choice in it (a file to pick, an embed's link)
  // keeps them followed until what it inserts lands.
  const insertChanges = useRef<TrackedChanges | null>(null);
  const insertPending = useRef(false);
  // The "/" menu is built once with the editor: these give it what holds now.
  const slashEnabled = useRef(false);
  const slashOffer = useRef<(editor: CoreEditor) => SlashItem[]>(() => []);
  const slashLater = useRef<(action: SlashLater, range: Range) => void>(() => undefined);
  // An image slider's bar (SliderView) is built with the editor too: this
  // gives its buttons what they do now.
  const sliderActions = useRef<ReturnType<SliderViewOptions['actions']>>({
    addPicture: () => undefined,
    changePicture: () => undefined,
    deleteSlide: () => undefined,
    options: () => undefined,
  });
  // A table's controls on touch (its view) likewise.
  const tableControls = useRef<ReturnType<TableViewOptions['actions']>>({
    addRow: () => undefined,
    addColumn: () => undefined,
    options: () => undefined,
  });
  // A chip tapped or clicked brings its row up; a pasted link that becomes a
  // chip says so in the notice, with Undo.
  const [chips] = useState(() =>
    chipKit({
      host: () => hostNow.current,
      translate: () => translate.current,
      pressed: () => setPendingRow('chip'),
      menu,
      notify: setNoticeState,
    }),
  );

  // A sound file's "Turn into text" is drawn by its view, built with the editor as well.
  const speechText = useSpeechToText({
    voice: host.voiceNotes,
    editable: !props.readOnly && props.ready !== false,
    notify: setNoticeState,
    translate,
  });

  // Built once: useEditor compares its options on every render and calls
  // setOptions when one changed, which here would be every frame of the
  // keyboard animation. Callbacks are exempt, and read the latest props.
  const [options] = useState<UseEditorOptions>(() => ({
    extensions: [
      ...createSchemaExtensions({
        undoRedo: !props.collaboration,
        extend: {
          table: (table) =>
            withTableRepair(
              withTableView(table, {
                words: () => ({
                  row: translate.current('rich-editor.table-row', 'Row'),
                  addRow: translate.current('rich-editor.table-add-row', 'Add row'),
                  column: translate.current('rich-editor.table-column', 'Column'),
                  addColumn: translate.current('rich-editor.table-add-column', 'Add column'),
                  handle: translate.current('rich-editor.insert-table', 'Table'),
                  options: translate.current('rich-editor.table-options', 'Table options'),
                }),
                actions: () => tableControls.current,
                offer: () => EDITOR_PROFILES[latest.current.profile].tables,
              }),
            ),
          image: (image) => withMediaView(image),
          video: (video) =>
            withMediaView(
              video,
              () => ({
                text: translate.current('rich-editor.insert-video', 'Video'),
                label: translate.current('rich-editor.media-options-video', 'Video options'),
              }),
              storage,
            ),
          file: (file) => withAudioPlayer(file, storage, speechText.speech),
          embed: (embed) =>
            withEmbedFacade(embed, (provider) =>
              translate.current('rich-editor.embed-play', 'Play {{ provider }}', { provider }),
            ),
          details: (details) =>
            withDetailsToggle(details, () => ({
              show: translate.current('rich-editor.details-show-content', 'Show content'),
              hide: translate.current('rich-editor.details-hide-content', 'Hide content'),
            })),
          taskItem: (item) => withTaskItemName(item, () => translate.current('rich-content.todo-empty', 'Empty to-do')),
          step: withoutGapCursor,
          tab: withoutGapCursor,
          carousel: (carousel) =>
            withSliderView(carousel, {
              words: () => ({
                previous: translate.current('rich-content.slide-previous', 'Previous slide'),
                next: translate.current('rich-content.slide-next', 'Next slide'),
                count: translate.current('rich-content.slide-count', 'Slide {{ current }} of {{ total }}'),
                addPicture: translate.current('rich-editor.carousel-add-image', 'Add picture slide'),
                addPictureShort: translate.current('rich-editor.carousel-add-image-short', 'Add picture'),
                changePicture: translate.current('rich-editor.carousel-change-image', 'Change picture'),
                deletePicture: translate.current('rich-editor.carousel-delete-image', 'Delete picture'),
                deleteSlide: translate.current('rich-editor.carousel-delete-slide', 'Delete slide'),
                options: translate.current('rich-editor.carousel-options', 'Image slider options'),
              }),
              actions: () => sliderActions.current,
              offer: () => EDITOR_PROFILES[latest.current.profile].carousel && latest.current.allowedSchema() >= 2,
              pictures: () => Boolean(hostNow.current.upload),
            }),
          tableOfContents: (contents) =>
            withContentsView(contents, () => ({
              title: translate.current('rich-content.contents', 'Contents'),
              empty: translate.current('rich-editor.contents-empty', 'Headings you add appear here.'),
            })),
          mention: chips.mention,
        },
      }),
      FocusAlone,
      // Right after the schema: the suggestion lists below keep their Enter,
      // and the lists' and Tiptap's own Enter come after these.
      StepKeys,
      TabKeys,
      CarouselKeys,
      // Backspace and Delete next to tabs, steps, a section or a table: into it.
      IntoBlockKeys,
      LeaveBlock,
      // Which tab shows: this editor's own, as decorations (never stored).
      TabsView.configure({
        names: () => ({ tab: translate.current('rich-content.tab', 'Tab {{ number }}') }),
      }),
      // A carousel's strip shows the slide the selection moves to.
      CarouselView,
      // On touch, "+ Add step" after the last step and a "+" tab after the
      // last title, where the dock's rows offer them.
      AddButtons.configure({
        words: () => ({
          step: translate.current('rich-editor.step-add', 'Add step'),
          tab: translate.current('rich-editor.tab-add', 'Add tab'),
        }),
        offer: () => {
          const capabilities = EDITOR_PROFILES[latest.current.profile];
          const schema2 = latest.current.allowedSchema() >= 2;

          return { steps: capabilities.steps && schema2, tabs: capabilities.tabs && schema2 };
        },
      }),
      // On touch, a table's own controls while the selection is in it, and
      // its sheet's cell, row and column marked while that is open.
      TableControls,
      ...(props.collaboration ?? []),
      // A step's or a section's empty title says what goes there; the note's
      // placeholder shows only while the whole editor is empty. An untitled
      // tab's name is TabsView's, in an attribute of its own.
      placeholders(() => ({
        stepTitle: translate.current('rich-editor.step-title-placeholder', 'Step title'),
        detailsTitle: translate.current('rich-editor.details-title-placeholder', 'Section title'),
        empty: placeholder.current,
      })),
      createMentionSuggestion({
        getResource: () => latest.current.getMentionResource(),
        // Days are built in: "@" offers them wherever the profile has mentions.
        dates: () => (EDITOR_PROFILES[latest.current.profile].mentions ? { locale: chips.locale() } : null),
        picked: (person) => personPicked.current(person),
        menu,
      }),
      ...chips.suggestions,
      chips.paste,
      createEmojiSuggestion({ menu, storage }),
      createSlashSuggestion({
        menu,
        enabled: () => slashEnabled.current,
        items: (current) => slashOffer.current(current),
        later: (action, range) => slashLater.current(action, range),
      }),
      TaskToggleWithoutFocus,
      LinkShortcut.configure({ open: () => openLinkSheet.current() }),
      ShortcutsKey.configure({ open: () => openShortcuts.current() }),
      Find.configure({ open: () => openFindBar.current() }),
      SchemaCeiling.configure({ allowed: () => latest.current.allowedSchema() }),
      MarkdownPaste.configure({
        enabled: () => markdownPaste.current !== null,
        pasted: (paste) => markdownPaste.current?.(paste),
      }),
      NativeFormatInput,
      TableRepairFirst,
      CodeHighlight,
      SelectMediaOnTap,
      KeepSelectedMedia,
      // A picture full screen in the read view's picture viewer, which speaks
      // the read view's words, in the editor's language when it opens.
      PictureViewer.configure({
        texts: () => richContentTexts((key, english) => translate.current(key, english)),
      }),
      BlockMoves,
      // A file on its way shows as a card where its block will go.
      UploadCards,
      // A link alone on its line shows as a card, where the host knows what its page is.
      LinkCards.configure({ preview: () => hostNow.current.linkPreview }),
      // The passages somebody commented on, on a surface that offers comments.
      ...(PROFILE_TOOLS[props.profile].comments
        ? [CommentLayer.configure({ pressed: (thread) => commentPressed.current(thread) })]
        : []),
      // Files pasted or dropped go in as blocks, where the profile has media
      // and the host an upload service to send them to.
      MediaDrop.configure({
        offer: filesOffered,
        take: (files, pos) => takeFiles.current(files, pos),
        dragging: setDropping,
      }),
      // Blocks pasted into a title or an image slider: none is lost, and neither comes apart.
      WholePaste,
    ],
    // Stored content opens at the schema ceiling, so what is shown is what is saved.
    content: props.collaboration ? undefined : atSchema(readEditorValue(props.initialValue), props.allowedSchema()),
    editable: !props.readOnly && props.ready !== false,
    immediatelyRender: true,
    // The dock subscribes to exactly what it shows (useEditorState); nothing
    // else re-renders on a keystroke, which matters on low-end Android.
    shouldRerenderOnTransaction: false,
    // Mandatory with collaboration: y-tiptap would otherwise delete what this
    // schema cannot build, and the deletion would sync to everyone.
    enableContentCheck: true,
    onContentError: ({ disableCollaboration }) => latest.current.onContentError?.(disableCollaboration),
    editorProps: {
      transformPastedHTML: withoutPageColors,
      attributes: () => ({
        class: 'zdoc zre__doc',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': ariaLabel.current,
        'aria-readonly': String(latest.current.readOnly || latest.current.ready === false),
        // ":" lists emoji on every surface, "@" members where the profile has mentions.
        'aria-autocomplete': 'list',
        autocapitalize: 'sentences',
        autocorrect: 'on',
        spellcheck: 'true',
        enterkeyhint: 'enter',
      }),
    },
    // `transaction` is the root one: whose change it was (isLocalEdit) is
    // the root's, whatever plugins appended to it.
    onUpdate: ({ editor, transaction }) => {
      latest.current.onChange(editor.getJSON());
      if (isLocalEdit(transaction)) {
        latest.current.onLocalEdit?.();
      }
    },
    onFocus: () => {
      hadFocus.current = true;
      setFocused(true);
      latest.current.onFocusChange(true);
    },
    onBlur: () => {
      // The list belongs to the caret: leaving the editor closes it.
      menu.set(SUGGESTION_CLOSED);
      setPendingRow(null);
      setFocused(false);
      latest.current.onFocusChange(false);
    },
  }));
  const editor = useEditor(options);
  speechText.attach(editor);
  // What is typed, kept on this device until it is sent; never on a live note.
  const { controls: drafts, offer: draftOffer } = useDraft(editor, {
    draft: props.collaboration ? null : (props.draft ?? null),
    storage,
    editable: !props.readOnly && props.ready !== false,
    allowedSchema: () => latest.current.allowedSchema(),
    notify: setNoticeState,
    translate,
  });
  // Chips for people who type no trigger ("+" and "/"), and a chip's row.
  const references = useReferences(editor, {
    host,
    profile: props.profile,
    people: props.getMentionResource(),
    picked: (person) => personPicked.current(person),
    container: dialog ?? document.body,
    touch: metrics.coarsePointer,
    locale: chips.locale,
    notify: setNotice,
    translate: t,
  });
  // A person is in: what the host offers for them (MentionSource.onPick), to
  // let them open what is written, say, is said as any notice with a button.
  personPicked.current = (person) => {
    const offer = latest.current.getMentionResource()?.onPick?.(person);
    if (offer) {
      setNoticeState({
        text: offer.text,
        undo: false,
        action: {
          label: offer.label,
          run: ({ refocus }) => {
            setNotice(offer.run() || null);
            if (refocus) {
              editor?.commands.focus();
            }
          },
        },
      });
    }
  };
  // Words, characters and reading time: under a note's text with a mouse, in
  // its Info sheet on touch, and a limit's counter on any surface.
  const tools = PROFILE_TOOLS[props.profile];
  const countsLine = tools.counts && !metrics.coarsePointer;
  // As the "⋯" sheet it came from: closed, the editor takes focus back, inside
  // the tap. If its code could not load, only if nothing else took focus
  // while it was on its way: someone who went on to the page's title, say,
  // stays there.
  const closeInfo = (failed: boolean) => {
    setInfoSheet(false);
    if (editor && (!failed || focusFree(editor.view.dom))) {
      editor.commands.focus();
    }
  };
  const counts = useCounts(editor, {
    line: countsLine,
    limit: props.characterLimit,
    onCharacterCount: props.onCharacterCountChange,
    info: infoSheet,
    container: dialog ?? document.body,
    onInfoClose: closeInfo,
    notify: setNoticeState,
    translate: t,
  });
  // Files on their way to the host's upload service, and how far they have
  // got: an insert's as cards in the text (UploadCards), until each is in.
  const uploads = useUploads(editor, {
    host,
    notify: setNoticeState,
    translate,
    onPendingUploadsChange: props.onPendingUploadsChange,
  });
  // Each as its own type makes it: a picture, a video, else a file block.
  takeFiles.current = (files, pos) => uploads.insert(files, { media: null, from: pos, to: pos, text: '' });

  // Takes edits, or stops, in the same commit as what is drawn for it (the
  // draft's offer, data-readonly), as the offer's description does: a key
  // pressed as the editor turns read-only, a held key's repeat say, never
  // edits it in between, nor sends that edit on a live note. Taking edits or
  // not is no edit, so no update event (`false`): onChange, the draft and the
  // contents block, which listen to updates, see none.
  useLayoutEffect(() => {
    editor?.setEditable(!props.readOnly && props.ready !== false, false);
  }, [editor, props.readOnly, props.ready]);

  // A new language (`t` is a new function only then): the words drawn with
  // the editor follow it at once, a video's button and the placeholders
  // alike (languageChanged).
  const language = useRef(t);
  useEffect(() => {
    if (editor && language.current !== t) {
      language.current = t;
      languageChanged(editor.view);
    }
  }, [editor, t]);

  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    setDialog(editor.view.dom.closest<HTMLElement>('[aria-modal="true"]'));
    latest.current.onReady({
      setContent: (value) => {
        // Stored content, not written here: the schema ceiling lets it in.
        editor
          .chain()
          .setMeta(SCHEMA_LOAD, true)
          .setContent(atSchema(readEditorValue(value), latest.current.allowedSchema()), { emitUpdate: false })
          .run();
      },
      getJSON: () => editor.getJSON(),
      focus: () => {
        editor.commands.focus();
      },
      blur: () => {
        editor.commands.blur();
      },
      insertContent: (content) => {
        const insertable = insertableContent(content, editor.schema);
        if (insertable === null) {
          return 'refused';
        }
        const at = hadFocus.current ? editor.state.selection.to : editor.state.doc.content.size;
        const before = editor.state.doc;
        // HTML passed here bypasses editor-core's linkHrefs: a bare host in a link stays as written.
        editor
          .chain()
          .command(({ tr, commands }) => {
            // Read as Tiptap's own insert reads it.
            const read = createNodeFromContent(insertable, editor.schema, {
              parseOptions: { preserveWhitespace: 'full' },
            });

            return (
              putWhole(tr, at, at, new Slice(Fragment.from(read), 0, 0)) !== null ||
              commands.insertContentAt(at, insertable, SAFE_INSERT)
            );
          })
          .run();

        // The command says yes even when a filter (the schema ceiling) drops
        // its transaction: only a changed document is an insert.
        return editor.state.doc === before ? 'refused' : 'inserted';
      },
      clearDraft: () => drafts.clear(),
      openHistory: () => openVersionHistory.current(),
      openComments: (threadId) => openComments.current(threadId),
      print: () => printNow.current(),
      characterCount: counts.characterCount,
      pendingUploads: uploads.pending,
    });

    return () => latest.current.onReady(null);
  }, [editor, drafts, counts.characterCount, uploads]);

  // While a draft is offered above the text, the textbox's description is
  // the offer, so a screen reader says it on coming into the text. Set on
  // the DOM, as the suggestion list's names are (below), in the same commit
  // as the offer: the description never names an offer that is gone, or
  // misses one drawn. Drawn only while the editor takes edits, and so said.
  const describeOffer = Boolean(draftOffer) && !props.readOnly && props.ready !== false;
  useLayoutEffect(() => {
    if (!editor || !describeOffer) {
      return undefined;
    }
    const dom = editor.view.dom;
    dom.setAttribute('aria-describedby', draftOfferId);

    return () => dom.removeAttribute('aria-describedby');
  }, [editor, describeOffer, draftOfferId]);

  // Read off the editor's element, so it holds from that touch on: a keyboard
  // can start going down then, before the click selects the block.
  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    const dom = editor.view.dom;
    const read = () => setNoKeyboard(dom.getAttribute('inputmode') === 'none');
    read();
    const observer = new MutationObserver(read);
    observer.observe(dom, { attributes: true, attributeFilter: ['inputmode'] });

    return () => observer.disconnect();
  }, [editor]);

  useEffect(() => {
    // The keyboard the editor sent away going down is not Back: the dock
    // stays, and a tap on text brings the keyboard back with no flicker.
    if (!focused || noKeyboard) {
      setKeyboardSeen(false);
    } else if (metrics.keyboardOpen) {
      setKeyboardSeen(true);
    }
  }, [focused, noKeyboard, metrics.keyboardOpen]);

  const editable = !props.readOnly && props.ready !== false;
  const commentsProvider = PROFILE_TOOLS[props.profile].comments ? (host.comments ?? null) : null;
  // The outline of the headings, from More: a panel beside a wide editor, else a sheet.
  const outline = useOutline(editor, {
    enabled: PROFILE_TOOLS[props.profile].outline && editable,
    coarse: metrics.coarsePointer,
    measured: commentsProvider !== null,
  });
  // The shortcuts (More, Mod-/): the keys with a mouse, the typing tips by touch.
  const shortcuts = useShortcuts(editor, {
    enabled: PROFILE_TOOLS[props.profile].shortcuts && editable,
    coarse: metrics.coarsePointer,
  });
  openShortcuts.current = shortcuts.fromKey;

  // The suggestion list's code, from the first focus of an editor that takes
  // edits on, so it is here by the time a trigger is typed; one that failed
  // is asked for again at the next focus, or as a list opens.
  useEffect(() => {
    if (List || !focused || !editable) {
      return undefined;
    }
    let mounted = true;
    const load = () => {
      loadSuggestionList().then(
        (code) => {
          if (mounted) {
            setList(() => code.SuggestionList);
          }
        },
        () => undefined,
      );
    };
    load();
    let open = menu.get().open;
    const stop = menu.subscribe(() => {
      if (menu.get().open && !open) {
        load();
      }
      open = menu.get().open;
    });

    return () => {
      mounted = false;
      stop();
    };
  }, [List, focused, editable, menu]);

  // autoFocus once the editor can be typed in: a note waits for its first
  // sync, so at creation it is not yet.
  useEffect(() => {
    if (editor && editable && latest.current.autoFocus && !autoFocused.current) {
      autoFocused.current = true;
      // The first page of an iPhone's web view, not touched yet, has no focus
      // to give: the text would hear of its own only with the first tap. The
      // dock coming up within that tap makes iOS take it for a hover, and send
      // no click: the caret stayed at the end, wherever the finger was.
      // Nor from a field somebody went to while the editor loaded, the page's
      // title say: the rest of what they type there would land in the text.
      if ((!isiOS() || document.hasFocus()) && !inField(document)) {
        editor.commands.focus('end');
      }
    }
  }, [editor, editable]);

  // Torn down while typing (a new session, an error): the shell comes back.
  useEffect(() => () => latest.current.onEditingChange(false), []);
  // Torn down with an insert on its way: nothing to follow any more.
  useEffect(() => () => insertChanges.current?.stop(), []);

  useEffect(() => {
    if (!notice) {
      return undefined;
    }
    let timer = 0;
    const expire = () => {
      // Never from under its button while that has focus (Tab, with a keyboard).
      if (undoButton.current && undoButton.current === document.activeElement) {
        timer = window.setTimeout(expire, NOTICE_MS);
      } else {
        setNoticeState(null);
      }
    };
    timer = window.setTimeout(expire, notice.undo || notice.action ? UNDO_NOTICE_MS : NOTICE_MS);

    return () => window.clearTimeout(timer);
  }, [notice]);

  // A block deleted from its controls: say so, and offer Undo until this
  // person's next edit, undo or redo, after which Undo would take back
  // something else. A collaborator's edits leave the offer: Undo takes back
  // one's own changes only. Any notice that offers Undo (`undo`) ends so.
  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    const offer = ({ transaction }: { transaction: Transaction }) => {
      const what = undoOffer(transaction);
      if (what === 'ended') {
        setNoticeState((current) => (current?.undo ? null : current));
      } else if (what) {
        setNoticeState({ text: deletedWords(what, translate.current), undo: true });
      }
    };
    editor.on('transaction', offer);

    return () => {
      editor.off('transaction', offer);
    };
  }, [editor]);

  // Version history, behind More options where the surface offers it and the host keeps versions.
  const history = useVersionHistory(editor, {
    provider: PROFILE_TOOLS[props.profile].history ? (host.history ?? null) : null,
    touch: metrics.coarsePointer,
    moreOpener: () => moreOpener.current,
    allowedSchema: () => latest.current.allowedSchema(),
    notify: setNoticeState,
    translate,
  });
  openVersionHistory.current = history.openHistory;
  // Where the host lends Markdown: pasted Markdown given its structure, and
  // a note taken out as Markdown behind More options.
  const markdown = useMarkdown(editor, {
    loader: host.markdown ?? null,
    offer: PROFILE_TOOLS[props.profile].markdown,
    touch: metrics.coarsePointer,
    saveFile: host.saveFile ?? null,
    allowedSchema: () => latest.current.allowedSchema(),
    notify: setNoticeState,
    translate,
  });
  markdownPaste.current = markdown.paste;
  // The host's to-do actions, in a to-do, where the surface offers them.
  const todoActions = useTodoActions(editor, {
    actions: PROFILE_TOOLS[props.profile].todoActions ? host.todoActions : undefined,
    notify: setNoticeState,
    translate,
  });
  // Where the host lends AI help, and Markdown for it: a ✨ in the toolbar,
  // and on a note with a mouse over the selection and in "/".
  const ai = useAi(editor, {
    ai: PROFILE_TOOLS[props.profile].ai ? (host.ai ?? null) : null,
    markdown: host.markdown ?? null,
    editable,
    touch: metrics.coarsePointer,
    container: dialog ?? document.body,
    allowedSchema: () => latest.current.allowedSchema(),
    notify: setNoticeState,
    translate,
  });

  const touch = metrics.coarsePointer;
  const placement: DockPlacement = touch && !dialog ? 'keyboard' : 'inline';
  // The comments on a note's passages, where the host keeps them: beside a wide editor, in the outline's place, else in
  // a sheet.
  const comments = useComments(editor, {
    provider: commentsProvider,
    wide: outline.wide,
    fullScreen: placement === 'keyboard',
    container: dialog ?? document.body,
    onPanel: () => outline.panelClose(false),
    notify: setNotice,
    translate: t,
  });
  openComments.current = comments.openThread;
  commentPressed.current = comments.pressed;
  // Find and replace, in a note: the find bar takes the dock's place while it
  // is open. Its code comes as Find is near: More options open, or the text
  // focused with a mouse, a chord from Mod-F.
  const find = useFind(editor, {
    enabled: PROFILE_TOOLS[props.profile].find,
    placement,
    editable,
    near: moreSheet || (!touch && focused),
    notify: setNoticeState,
    translate: t,
  });
  openFindBar.current = find.open;
  const findShown = find.bar !== null;
  // The host's templates, from "+" and "/" where the surface offers them.
  const templates = useTemplates(editor, {
    provider: PROFILE_TOOLS[props.profile].templates ? (host.templates ?? null) : null,
    title: host.title,
    savable: props.profile === 'note',
    markdown: host.markdown ?? null,
    editable,
    fullScreen: placement === 'keyboard',
    container: dialog ?? document.body,
    allowedSchema: () => latest.current.allowedSchema(),
    notify: setNotice,
    translate: t,
  });
  // Print or save as PDF, from More options and the handle.
  const print = usePrint(editor, {
    lend: (PROFILE_TOOLS[props.profile].print && host.print) || null,
    title: host.title,
    references: host.references,
    touch,
    say: setNotice,
    translate,
  });
  printNow.current = print.print;
  // Voice notes, from "+" and "/", which list them where files can go in (insertItems).
  const voice = useVoiceNotes(editor, {
    voice: host.voiceNotes ?? null,
    editable,
    touch,
    language: chips.locale(),
    container: dialog ?? document.body,
    insert: (file, range) =>
      uploads.insert([file], {
        media: 'file',
        ...range,
        text: range.from < range.to ? (editor?.state.doc.textBetween(range.from, range.to) ?? '') : '',
      }),
    notify: setNotice,
    translate: t,
  });
  // The selected picture cropped, turned, drawn on: it goes in the place of the one it was, as a
  // replaced one does (replaceMedia, below, once there is an editor).
  const replacePicture = useRef<(file: File, picture: EditedPicture) => void>(() => undefined);
  const pictureEdit = usePictureEdit(editor, {
    enabled: editable && EDITOR_PROFILES[props.profile].media && Boolean(host.upload),
    policy: host.imagePolicy,
    fullScreen: placement === 'keyboard',
    container: dialog ?? document.body,
    replace: (file, picture) => replacePicture.current(file, picture),
    notify: setNotice,
    translate: t,
  });
  // "/" is for notes, with a mouse: phones keep the dock and "+", and the
  // comment and description composers never had it.
  slashEnabled.current = !touch && props.profile === 'note';
  slashOffer.current = (current) => {
    const capabilities = EDITOR_PROFILES[latest.current.profile];
    // "/" may be for a chip: what finds one starts loading.
    if (references.offer.dates || references.offer.kinds.length > 0) {
      prepareChipFlows();
    }
    if (voice.offered) {
      prepareVoiceSheet();
    }

    return slashItems(
      current,
      {
        capabilities: insertableWith(capabilities, hostNow.current),
        canMention: capabilities.mentions && Boolean(latest.current.getMentionResource()),
        allowed: latest.current.allowedSchema(),
        references: references.offer,
        ai: ai.open !== null,
        templates: templates.offered,
        voice: voice.offered,
      },
      translate.current,
    );
  };
  // Back closed the keyboard but left the editor focused: done typing. Not
  // when the editor sent it away (until the effect above forgets it was seen).
  const keyboardDismissed = placement === 'keyboard' && focused && keyboardSeen && !noKeyboard && !metrics.keyboardOpen;
  // This editor draws its suggestion list while it has focus (and on a phone
  // its keyboard), once the list's code is in: the code coming is not enough,
  // as this editor draws the list in a render of its own after it (another
  // editor's having it, even less).
  const listDrawn = focused && !keyboardDismissed && List !== null;

  // The textbox names the open list and its highlighted option, so a screen
  // reader follows the arrows while focus stays in the text, and the keys a
  // list takes are the list's (suggestionKeyDown): both from the commit that
  // draws it, never while it is not drawn. Set on the DOM directly:
  // ProseMirror leaves the root's attributes it did not write alone, and a
  // view update per highlighted name could cut into a composition.
  useLayoutEffect(() => {
    if (!editor) {
      return undefined;
    }
    const dom = editor.view.dom;
    const sync = () => {
      const { open, failed, index } = menu.get();
      const drawn = open && listDrawn;
      // A line that says the search failed is no list to name: a status says it.
      if (drawn && !failed) {
        dom.setAttribute('aria-controls', listId);
        dom.setAttribute('aria-activedescendant', suggestionOptionId(listId, index));
      } else {
        dom.removeAttribute('aria-controls');
        dom.removeAttribute('aria-activedescendant');
      }
      markSuggestionListDrawn(menu, drawn);
    };
    sync();
    const stop = menu.subscribe(sync);

    return () => {
      stop();
      markSuggestionListDrawn(menu, false);
    };
  }, [editor, menu, listId, listDrawn]);

  const sheetUp =
    sheetOpen ||
    Boolean(colorSheet) ||
    tableSheet ||
    languageSheet ||
    emojiSheet ||
    moreSheet ||
    history.open ||
    templates.open ||
    voice.open ||
    pictureEdit.isOpen ||
    comments.isSheet ||
    outline.sheet ||
    shortcuts.sheet ||
    infoSheet ||
    altSheet !== undefined ||
    contentsTitle !== undefined ||
    Boolean(linkSheet) ||
    references.sheetOpen ||
    ai.sheetOpen;
  const dockShown =
    Boolean(editor) &&
    editable &&
    !sheetUp &&
    !findShown &&
    (placement === 'inline' || (focused && !keyboardDismissed));
  // Blocks dragged by a grip at the text's edge, in notes: with a mouse, or by touch while the text is written in.
  const blockHandle = useBlockHandle(editor, {
    enabled: props.profile === 'note' && editable && (!touch || (focused && dockShown)),
    touch,
    translate: t,
  });
  // Above the text, the dock stays while a sheet is open over the page, taking no press: gone, it would let the text
  // move up under it, and back down as the sheet closes. Over the keyboard, a sheet comes in its place.
  const dockWaits = Boolean(editor) && editable && placement === 'inline' && sheetUp && !findShown;
  // The bottom bar makes way for the dock on a phone, or the find bar in its
  // place, with the keyboard up or down, and for typing with the keyboard up
  // (a dialog's dock is inline).
  const editing =
    (placement === 'keyboard' && (dockShown || findShown)) || (focused && editable && metrics.keyboardOpen);
  // What covers the bottom of the screen over the keyboard: the dock, or the find bar in its place.
  const keyboardCover = dockShown ? DOCK_HEIGHT : find.cover;

  useEffect(() => {
    latest.current.onEditingChange(editing);
  }, [editing]);

  // The list goes with the keyboard too: it would otherwise drop onto the
  // returning bottom nav, with the editor still focused.
  useEffect(() => {
    if (keyboardDismissed) {
      menu.set(SUGGESTION_CLOSED);
    }
  }, [keyboardDismissed, menu]);

  // Keep the caret clear of the keyboard and the dock: ProseMirror scrolls the
  // selection into view, but only knows the margins it is given. They go to the
  // view directly (setOptions would rebuild nothing, but compares), and never
  // mid-composition: updating the view while a mark is pending can make
  // ProseMirror drop the IME's composition.
  useEffect(() => {
    if (!editor || !touch) {
      return undefined;
    }
    // In a dialog the keyboard is the dialog's to make room for, as the sheets
    // here do: counted once more, it takes a caret in view on to the top. Asked
    // of the page, since `dialog` is not known yet as an editor opens.
    const inDialog = editor.view.dom.closest('[aria-modal="true"]') !== null;
    // A page that scrolls itself is measured by ProseMirror as what is visible
    // of it, the keyboard left out: counted here too, it takes a caret in view
    // on to the top of the screen, and a short page to its end. Only on an
    // iPhone, where it was seen.
    const covered = inDialog || (isiOS() && pageScrolls(editor.view.dom)) ? 0 : metrics.inset;
    const margin = { top: 24, bottom: covered + Math.max(DOCK_HEIGHT, find.cover) + 24, left: 0, right: 0 };
    const apply = () => {
      editor.view.setProps({ scrollMargin: margin, scrollThreshold: margin });
      if (focused && metrics.keyboardOpen && !inDialog) {
        editor.commands.scrollIntoView();
      }
    };
    if (!editor.view.composing) {
      apply();

      return undefined;
    }
    let timer = 0;
    const later = () => {
      timer = window.setTimeout(apply, 50);
    };
    const dom = editor.view.dom;
    dom.addEventListener('compositionend', later, { once: true });

    return () => {
      dom.removeEventListener('compositionend', later);
      window.clearTimeout(timer);
    };
  }, [editor, touch, metrics.inset, metrics.keyboardOpen, focused, find.cover]);

  // A file dialog closed without a file: the insert it was for is off.
  useEffect(() => {
    const inputs = Object.values(pickers.current).filter((input): input is HTMLInputElement => Boolean(input));
    const cancel = () => {
      if (pickTarget.current.kind === 'insert') {
        insertChanges.current?.stop();
        insertChanges.current = null;
        insertPending.current = false;
      }
      pickTarget.current = { kind: 'insert' };
    };
    for (const input of inputs) {
      input.addEventListener('cancel', cancel);
    }

    return () => {
      for (const input of inputs) {
        input.removeEventListener('cancel', cancel);
      }
    };
  }, [editor]);

  // The table sheet's cell, as the dock shows the caret's: undefined while
  // no sheet is open, null once the cell is gone.
  const tableSheetState = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) {
        return undefined;
      }
      const pos = tableSheetCell(current.state);

      return typeof pos === 'number' ? tableStateAt(current.state, pos) : pos;
    },
  });
  // The sheet's cell gone, deleted here or by a collaborator: the sheet
  // closes, saying so, and acts nowhere else. Likewise, silently, once the
  // editor may not be edited, or the cell is no longer kept (undefined):
  // a sheet shown on nothing would keep the dock away.
  useEffect(() => {
    if (!editor || !tableSheet || (tableSheetState != null && editable)) {
      return;
    }
    if (tableSheetCell(editor.state) !== undefined) {
      editor.view.dispatch(closeTableSheet(editor.state.tr));
    }
    setTableSheet(false);
    if (tableSheetState === null) {
      setNotice(translate.current('rich-editor.table-cell-gone', 'That cell was deleted, so its options closed.'));
    }
  }, [editor, tableSheet, tableSheetState, editable, setNotice]);

  if (!editor) {
    return null;
  }

  const capabilities = EDITOR_PROFILES[props.profile];
  // What "+" offers: no file to pick without an upload service to send it to.
  const insertable = insertableWith(capabilities, host);
  const canMention = capabilities.mentions && Boolean(props.getMentionResource());
  const canInsert =
    insertItems(insertable, canMention, props.allowedSchema(), t, references.offer, templates.offered, voice.offered)
      .length > 0;

  // The sheet edits the link the caret is in, links the selection, or puts a
  // new link at the caret, asking for its text. Not in code: no link goes there.
  const openLink = () => {
    if (!editor.isEditable || !canLink(editor)) {
      return false;
    }
    const href = editor.isActive('link') ? String(editor.getAttributes('link')['href'] ?? '') : '';
    setLinkSheet({ href, editing: Boolean(href), withText: !href && editor.state.selection.empty });

    return true;
  };
  openLinkSheet.current = openLink;

  // Each runs inside the tap, focus() first: on iOS the keyboard comes back.
  const applyLink = (href: string, text: string) => {
    const request = linkSheet;
    setLinkSheet(null);
    const chain = editor.chain().focus();
    (request?.withText ? insertLink(chain, href, text) : setLinkHref(chain, href)).run();
  };
  // An embed from the "+" sheet, where the caret was, or in place of "/embed":
  // a provider's link plays, any other web link goes in as a link, the
  // address as typed.
  const openEmbed = () => {
    insertPending.current = true;
    setLinkSheet({ href: '', editing: false, withText: false, embed: true });
  };
  const insertEmbed = (value: string) => {
    setLinkSheet(null);
    const range = insertRange(insertChanges.current, insertTarget.current);
    stopInsertTracking();
    if (!editor.isEditable) {
      return;
    }
    const embed = parseEmbedUrl(value);
    if (embed) {
      // Selected once in, as insertContentAt leaves it: its row comes up.
      insertBlock(
        editor.chain().focus().deleteRange(range),
        { type: 'embed', attrs: { provider: embed.provider, providerId: embed.id, url: embed.url } },
        () => undefined,
        range.from,
      ).run();
      return;
    }
    const href = normalizeHref(value);
    if (href) {
      insertLink(editor.chain().focus().deleteRange(range).setTextSelection(range.from), href, value).run();
    }
  };
  const removeSheetLink = () => {
    setLinkSheet(null);
    removeLink(editor.chain().focus()).run();
  };
  const closeLink = () => {
    if (linkSheet?.embed) {
      stopInsertTracking();
    }
    setLinkSheet(null);
    editor.commands.focus();
  };
  // Only what the read view would open: a stored address may be anything.
  const openHref = (href: string) => {
    const target = linkTarget(href);
    if (!target) {
      return;
    }
    if (openUrl) {
      openUrl(target.href, 'link');
    } else {
      window.open(target.href, '_blank', 'noopener,noreferrer');
    }
  };

  // As the "+" sheet: on a phone it takes the keyboard's place; a choice brings it back.
  const showColorSheet = (target: 'text' | 'cell' | 'divider') => {
    if (touch) {
      editor.commands.blur();
    }
    setColorsRefocus(true);
    setColorSheet(target);
  };
  const openColors = () => showColorSheet('text');
  const openCellColors = () => showColorSheet('cell');
  const openDividerColors = () => showColorSheet('divider');

  // The code block the caret is in, and where it starts.
  const codeAtCaret = () => {
    const { $from } = editor.state.selection;

    return $from.parent.type.name === 'codeBlock' ? { node: $from.parent, at: $from.before() } : null;
  };
  // As the color sheet: on a phone it takes the keyboard's place; a choice brings it back.
  const openLanguages = () => {
    if (touch) {
      editor.commands.blur();
    }
    setLanguageSheet(true);
  };
  const chooseLanguage = (language: string | null) => {
    setLanguageSheet(false);
    editor.chain().focus().updateAttributes('codeBlock', { language }).run();
  };
  const closeLanguages = () => {
    setLanguageSheet(false);
    editor.commands.focus();
  };
  // The "⋯" sheet's entries: the tools for the whole text this surface
  // offers, in one order for every tool, top to bottom: find, the outline,
  // the comments, Info, Markdown's, print, saving a template, version history, and help, always last.
  const moreItems: MoreItem[] = [];
  // The find bar, in the dock's place; with a mouse, the entry shows Mod-F, which does the same.
  if (PROFILE_TOOLS[props.profile].find) {
    moreItems.push({
      id: 'find',
      label: t('rich-editor.find', 'Find'),
      icon: 'search',
      keys: touch ? undefined : FIND_KEY,
      run: () => find.open(),
    });
  }
  if (outline.hasHeadings) {
    moreItems.push({
      id: 'outline',
      label: t('rich-editor.outline', 'Outline'),
      icon: 'toc',
      run: () => {
        comments.closePanel();
        outline.choose();
      },
    });
  }
  if (comments.item) {
    moreItems.push(comments.item);
  }
  // With a mouse, the status line under the text says it all; on touch, a sheet does.
  if (tools.counts && touch) {
    moreItems.push({
      id: 'info',
      label: t('rich-editor.counts-info', 'Info'),
      icon: 'info',
      run: () => setInfoSheet(true),
    });
  }
  moreItems.push(...markdown.items);
  if (print.item) {
    moreItems.push(print.item);
  }
  if (templates.item) {
    moreItems.push(templates.item);
  }
  if (history.item) {
    moreItems.push(history.item);
  }
  if (shortcuts.offered) {
    moreItems.push(
      touch
        ? {
            id: 'typing-tips',
            label: t('rich-editor.typing-tips', 'Typing tips'),
            icon: 'keyboard',
            run: shortcuts.show,
          }
        : {
            id: 'shortcuts',
            label: t('rich-editor.shortcuts', 'Keyboard shortcuts'),
            icon: 'keyboard',
            keys: SHORTCUTS_KEY,
            run: shortcuts.show,
          },
    );
  }
  // As the "+" sheet: on a phone it takes the keyboard's place.
  const openMore = () => {
    moreOpener.current = openerOf(document.activeElement, editor);
    outline.beforeMore();
    markdown.preload();
    if (touch) {
      editor.commands.blur();
    }
    setMoreSheet(true);
  };
  // Closed with nothing chosen: the editor takes focus back, inside the tap.
  const closeMore = () => {
    setMoreSheet(false);
    editor.commands.focus();
  };
  // An entry runs inside the tap that chose it, once the sheet has closed: it
  // may open another sheet, or give the editor focus back itself.
  const chooseMore = (item: MoreItem) => {
    setMoreSheet(false);
    item.run();
  };
  // As the color sheet: on a phone it takes the keyboard's place; a pick brings it back.
  const openEmoji = () => {
    if (!editor.isEditable) {
      return;
    }
    // From the dock: at the selection, nothing to follow.
    stopInsertTracking();
    if (touch) {
      editor.commands.blur();
    }
    setEmojiSheet(true);
  };
  // Inside the tap: focus() first brings the keyboard back on iOS. The emoji
  // replaces the selection, as a keyboard's does, in the selection's marks;
  // opened by "/emoji", it replaces that.
  const insertEmoji = (emoji: string, id: string) => {
    setEmojiSheet(false);
    const target = insertTarget.current;
    const range = insertChanges.current && target.text ? insertRange(insertChanges.current, target) : null;
    stopInsertTracking();
    const chain = editor.chain().focus();
    if (!editor.isEditable) {
      chain.run();

      return;
    }
    rememberEmoji(storage, id);
    chain
      .command(({ tr }) => {
        if (range) {
          tr.insertText(emoji, range.from, range.to);
        } else {
          tr.insertText(emoji);
        }

        return true;
      })
      .run();
  };
  const closeEmoji = () => {
    setEmojiSheet(false);
    stopInsertTracking();
    editor.commands.focus();
  };
  // Inside the tap: a WebView lets a page write the clipboard only then.
  const copyCode = () => {
    const code = codeAtCaret()?.node.textContent;
    if (!code) {
      return;
    }
    const copied = navigator.clipboard?.writeText(code) ?? Promise.reject(new Error('No clipboard'));
    copied.then(
      () => setNotice(t('rich-editor.code-copied', 'Code copied.')),
      () => setNotice(t('rich-editor.code-copy-failed', "Couldn't copy the code. Select it and copy it yourself.")),
    );
  };
  // Asked as the dock draws: a formatter whose canFormat throws offers no
  // Beautify, and the dock still draws (one whose format throws reads as one
  // that could not load, below).
  const canFormatCode = (language: string): boolean => {
    try {
      return host.codeFormatter?.canFormat(language) ?? false;
    } catch {
      return false;
    }
  };
  // The host's formatter, which may load on the first press (Prettier does).
  // The block is formatted where it was pressed, only if it is unchanged
  // since and the editor still takes edits.
  const beautifyCode = async () => {
    const formatter = host.codeFormatter;
    const code = codeAtCaret();
    if (!formatter || !code) {
      return;
    }
    const { node } = code;
    // Every change while the formatter works, typed or a collaborator's, moves the block.
    const changes = trackChanges(editor);
    // The first press may download the formatter: on a slow line, that takes a while.
    setNotice(t('rich-editor.code-beautifying', 'Formatting the code…'));
    const result = await Promise.resolve()
      .then(() => formatter.format(node.textContent, String(node.attrs['language'] ?? '')))
      // A formatter that throws is one that could not load or run.
      .catch((): CodeFormatResult => ({ failed: 'unavailable' }))
      .finally(() => changes.stop());
    if (editor.isDestroyed) {
      return;
    }
    if ('failed' in result) {
      setNotice(
        result.failed === 'too-long'
          ? t('rich-editor.code-beautify-too-long', 'This code is too long to format.')
          : result.failed === 'unavailable'
            ? t(
                'rich-editor.code-beautify-unavailable',
                "Couldn't load the formatter. Check your connection and try again.",
              )
            : t('rich-editor.code-beautify-failed', "This code couldn't be formatted. Check it for errors."),
      );

      return;
    }
    // Not into an editor that stopped taking edits meanwhile (a note gone
    // view-only): the server would drop the change, and every edit built on
    // it after.
    if (!editor.isEditable) {
      setNotice(t('rich-editor.not-editable-now', "This can't be edited right now."));

      return;
    }
    // Not into a block that changed meanwhile, or that is gone: found where
    // it was pressed (the same block can sit in two places), else as the one
    // code block equal to it, after a collaborator's edit rewrote the table,
    // list or callout around it.
    const at = findAgain(
      editor.state.doc,
      changes,
      code.at,
      (child) => child.type.name === 'codeBlock' && child.eq(node),
    );
    if (at === null) {
      setNotice(t('rich-editor.code-beautify-changed', 'The code changed while it was being formatted. Try again.'));

      return;
    }
    const formatted = result.code;
    if (formatted === node.textContent) {
      setNotice(t('rich-editor.code-beautify-unchanged', 'The code is already formatted.'));

      return;
    }
    setNotice(null);
    const from = at + 1;
    const to = from + node.content.size;
    editor
      .chain()
      .command(({ tr }) => {
        // ProseMirror has no empty text node: code that formats to nothing is removed.
        if (formatted) {
          tr.replaceWith(from, to, editor.schema.text(formatted));
        } else {
          tr.delete(from, to);
        }

        return true;
      })
      .run();
  };

  const stopInsertTracking = () => {
    insertChanges.current?.stop();
    insertChanges.current = null;
    insertPending.current = false;
  };
  // Where an insert lands, moved by every change since it started: the point
  // the "+" sheet was opened at, or, if that place is gone (its range
  // deleted), where the selection is. From "/", the "/query" typed for it,
  // replaced if it is still there as typed; else the point after it. A
  // collaborator's change anywhere in the same top-level block takes the
  // place away as well, since y-tiptap replaces a changed block whole, so
  // every position in it maps as deleted; the selection, which y-tiptap
  // restores, is then still just after the "/query", which goes if it sits
  // there as typed.
  const insertRange = (changes: TrackedChanges | null, target: InsertTarget): { from: number; to: number } => {
    const size = editor.state.doc.content.size;
    const map = (pos: number, assoc: number) =>
      changes ? changes.moves.mapResult(pos, assoc) : { pos, deleted: false };
    const end = map(target.to, 1);
    const to = Math.min(end.deleted ? editor.state.selection.to : end.pos, size);
    if (target.from === target.to) {
      return { from: to, to };
    }
    const start = end.deleted ? { pos: to - target.text.length, deleted: false } : map(target.from, -1);
    const typed = !start.deleted && start.pos < to && editor.state.doc.textBetween(start.pos, to) === target.text;

    return typed ? { from: start.pos, to } : { from: to, to };
  };

  const openInsert = () => {
    stopInsertTracking();
    const at = editor.state.selection.to;
    insertTarget.current = { from: at, to: at, text: '' };
    insertChanges.current = trackChanges(editor);
    // The sheet may offer chips and a voice note: what finds one, and what records, starts loading.
    if (references.offer.dates || references.offer.kinds.length > 0) {
      prepareChipFlows();
    }
    if (voice.offered) {
      prepareVoiceSheet();
    }
    // On a phone the sheet takes the keyboard's place; a choice brings it back.
    if (touch) {
      editor.commands.blur();
    }
    setSheetTable(false);
    setSheetOpen(true);
  };
  // The table from the size, where the sheet was opened or in place of "/table".
  const insertTable = (size: TableSize) => {
    if (!editor.isEditable) {
      return;
    }
    const target = insertTarget.current;
    const range = target.text ? insertRange(insertChanges.current, target) : null;
    const chain = editor.chain().focus();
    if (insertNewTable(range ? chain.deleteRange(range) : chain, size, range?.from).run()) {
      // Its row comes up once, with the caret in its first cell; a later tap
      // into a table brings the text row, with the table's button.
      setPendingRow('table');
    }
  };
  // A "/" item that finishes later: it is followed from now, as the "+"
  // sheet's are, and lands in place of "/query".
  slashLater.current = (action, range) => {
    // AI help works on the whole text, without "/query".
    if (action.kind === 'ai') {
      editor.chain().focus().deleteRange(range).run();
      ai.open?.(true);

      return;
    }
    stopInsertTracking();
    insertTarget.current = { from: range.from, to: range.to, text: editor.state.doc.textBetween(range.from, range.to) };
    insertChanges.current = trackChanges(editor);
    if (action.kind === 'pick') {
      pick(action.media, { kind: 'insert', into: action.into });
    } else if (action.kind === 'embed') {
      openEmbed();
    } else if (action.kind === 'table') {
      setSheetTable(true);
      setSheetOpen(true);
    } else if (action.kind === 'reference' || action.kind === 'date') {
      insertReference(action);
    } else if (action.kind === 'templates') {
      templates.show(takeInsertPlace());
    } else if (action.kind === 'voice') {
      voice.show(takeInsertPlace());
    } else {
      setEmojiSheet(true);
    }
  };
  // What an entry from "+" or "/" puts in later (a chip searched for) takes
  // the insert's place over, as an upload does: another "+" follows its own
  // from here.
  const takeInsertPlace = (): InsertPlace => {
    const changes = insertChanges.current;
    const target = insertTarget.current;
    insertChanges.current = null;
    insertPending.current = false;

    return { range: () => insertRange(changes, target), stop: () => changes?.stop() };
  };
  const insertReference = (entry: ReferenceEntry) => references.insert(entry, takeInsertPlace());

  const pick = (media: Media, target: PickTarget = { kind: 'insert' }) => {
    const input = pickers.current[media];
    // No picker opens without an upload service to send what is picked to
    // (EditorHost.upload), even from a sheet drawn while there was one.
    if (!input || !host.upload) {
      if (target.kind === 'slide') {
        target.changes.stop();
      }

      return;
    }
    // A slide's picker closed with no file picked: its place is followed no more.
    const previous = pickTarget.current;
    if (previous.kind === 'slide' && previous !== target) {
      previous.changes.stop();
    }
    pickTarget.current = target;
    insertPending.current ||= target.kind === 'insert';
    // The picker filters by what the server takes, so a refused type is never
    // uploaded in full first. Read now: the host's list lands after mount.
    const accepted = media === 'file' ? (host.acceptedFileTypes?.() ?? []).join(',') : `${media}/*`;
    input.accept = accepted;
    // Several pictures or files at once to put in, or to add as slides; one
    // to replace one, and one video at a time.
    input.multiple = target.kind !== 'replace' && media !== 'video';
    input.click();
  };

  const onPicked = async (media: Media, input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    const target = pickTarget.current;
    pickTarget.current = { kind: 'insert' };
    // An insert takes the "+" sheet's tracking over, and its place: another
    // "+" follows its own from here.
    const changes = target.kind === 'insert' ? insertChanges.current : null;
    const at = insertTarget.current;
    if (target.kind === 'insert') {
      insertChanges.current = null;
      insertPending.current = false;
    }
    try {
      // Each file is checked as it goes (useUploads): its type, its size.
      const [file] = files;
      if (!file) {
        return;
      }
      if (target.kind === 'slide') {
        await uploads.slides(files, target);

        return;
      }
      if (target.kind === 'replace') {
        await replaceMedia(media, file, target);

        return;
      }
      // Where the "+" sheet was opened (or in place of "/image"), moved by
      // every change since; from here each file's card follows it
      // (UploadCards) until its block is in.
      const range = insertRange(changes, at);
      uploads.insert(files, {
        media,
        ...range,
        text: range.from < range.to ? at.text : '',
        ...(target.into ? { into: target.into } : {}),
      });
    } finally {
      changes?.stop();
      if (target.kind === 'slide') {
        target.changes.stop();
      }
    }
  };
  // The dock's "Add picture slide": the picker, the picture to land after the slide the selection is on.
  const addImageSlide = () => {
    const at = slideAt(editor.state);
    if (at) {
      pick('image', {
        kind: 'slide',
        carouselPos: at.carousel.pos,
        index: at.index,
        anchor: at.slide.node,
        changes: trackChanges(editor),
      });
    }
  };
  // An image slider's bar (SliderView), on the slide in view when tapped:
  // the dock's row's actions on that slide, and that row. Each checks the
  // slide is still there, and the editor takes edits.
  sliderActions.current = {
    addPicture: (carouselPos, index) => {
      const slide = editor.isEditable ? slideIn(editor.state.doc, carouselPos, index) : null;
      if (slide) {
        pick('image', { kind: 'slide', carouselPos, index, anchor: slide.node, changes: trackChanges(editor) });
      }
    },
    changePicture: (carouselPos, index) => {
      const slide = editor.isEditable ? slideIn(editor.state.doc, carouselPos, index) : null;
      if (slide?.node.type.name === 'image') {
        pick('image', { kind: 'replace', pos: slide.pos, src: slide.node.attrs['src'] });
      }
    },
    // As the row's Delete, the notice offering Undo; the keyboard as it was.
    deleteSlide: (carouselPos, index) => {
      if (editor.isEditable && slideIn(editor.state.doc, carouselPos, index)) {
        editor
          .chain()
          .command(({ tr }) => Boolean(selectSlide(tr, carouselPos, index)))
          .command(({ state, dispatch }) => deleting(slideDeleted, deleteSlide)(state, dispatch))
          .run();
      }
    },
    // The slide selected first, so a picture asks for no keyboard before
    // the editor takes focus; then the dock opens on the slider's row.
    options: (carouselPos, index) => {
      if (editor.isEditable && slideIn(editor.state.doc, carouselPos, index)) {
        editor
          .chain()
          .command(({ tr }) => Boolean(selectSlide(tr, carouselPos, index)))
          .run();
        editor.view.focus();
        setPendingRow('carousel');
      }
    },
  };

  // A table's controls on touch (its view): "＋ Thêm hàng", the "＋" for a
  // column, and "Bảng ▾" for its sheet. Each acts on the table as it is at
  // the tap, from the cell the selection is in there (the table's first if
  // the selection left it), and never brings the keyboard up: the editor
  // keeps the focus it has.
  const onTable = (tablePos: number, command: (chain: ChainedCommands) => ChainedCommands) => {
    const cellPos = editor.isEditable ? cellToActOn(editor.state, tablePos) : null;
    if (cellPos === null) {
      return;
    }
    const select = selectCell(editor.state, cellPos);
    if (select) {
      editor.view.dispatch(select);
    }
    runOnTable(editor, command, editor.view.hasFocus());
  };
  const openSheetOfTable = (tablePos: number, handle: HTMLElement) => {
    const cellPos = editor.isEditable ? cellToActOn(editor.state, tablePos) : null;
    if (cellPos === null) {
      return;
    }
    // As the color sheet: on a phone it takes the keyboard's place.
    if (touch) {
      editor.commands.blur();
    }
    tableHandle.current = handle;
    editor.view.dispatch(openTableSheet(editor.state.tr, cellPos));
    setTableSheet(true);
  };
  tableControls.current = {
    addRow: (tablePos) => onTable(tablePos, addLastRow),
    addColumn: (tablePos) => onTable(tablePos, addLastColumn),
    options: openSheetOfTable,
  };
  const shutTableSheet = () => {
    if (tableSheetCell(editor.state) !== undefined) {
      editor.view.dispatch(closeTableSheet(editor.state.tr));
    }
    setTableSheet(false);
  };
  // Focus back on the handle that opened the sheet, as on a dialog's opener,
  // which brings no keyboard: the one of the table the selection is in now
  // if that one went (the table drawn again). None once the table is gone:
  // the keyboard stays down, and the notice offers Undo.
  const focusTableHandle = () => {
    const handle = tableHandle.current?.isConnected
      ? tableHandle.current
      : editor.view.dom.querySelector<HTMLElement>('.zre-table--active .zre-table__handle');
    tableHandle.current = null;
    handle?.focus({ preventScroll: true });
  };
  // An action from the table's sheet, on its cell as it is now: the caret
  // put there first (a selection only), as the table's commands act on the
  // caret's cell. No focus for the editor, so no keyboard, and the cell
  // colors sheet keeps it down too.
  const actOnSheetCell = (action: TableAction) => {
    const cellPos = tableSheetCell(editor.state);
    shutTableSheet();
    if (cellPos === null) {
      setNotice(t('rich-editor.table-cell-gone', 'That cell was deleted, so its options closed.'));
    }
    if (typeof cellPos !== 'number' || !editor.isEditable) {
      focusTableHandle();

      return;
    }
    const select = selectCell(editor.state, cellPos);
    if (select) {
      editor.view.dispatch(select);
    }
    if (action.run === 'cell-colors') {
      setColorsRefocus(false);
      setColorSheet('cell');

      return;
    }
    runOnTable(editor, action.run, false);
    focusTableHandle();
  };
  const dismissTableSheet = () => {
    shutTableSheet();
    focusTableHandle();
  };

  // The selected media block's own row: each reads the selection when pressed.
  const sizeMedia = (size: MediaSizeChoice) => {
    const selected = selectedMedia(editor.state);
    if (!selected) {
      return;
    }
    const width = size === 'full' ? null : MEDIA_WIDTHS[size];
    const ratio = mediaRatio(editor.view, selected.pos, selected.node);
    editor
      .chain()
      .focus()
      .command(({ tr }) => {
        tr.setNodeMarkup(selected.pos, undefined, { ...selected.node.attrs, ...sizeAttrs(width, ratio) });

        return true;
      })
      .run();
  };
  // Where it sits, a picture's corners, a video's playback (schema 2): the
  // row reads them, and writes canonical values in one transaction.
  const setMediaAttributes = (attrs: Readonly<Record<string, unknown>>) => {
    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => setMediaAttrs(attrs)(state, dispatch))
      .run();
  };
  // A divider's line and color (schema 2), likewise.
  const setDividerAttributes = (attrs: Readonly<Record<string, unknown>>) => {
    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => setDividerAttrs(attrs)(state, dispatch))
      .run();
  };
  const openAlt = () => {
    const selected = selectedMedia(editor.state);
    if (selected?.node.type.name === 'image') {
      const alt = selected.node.attrs['alt'];
      setAltSheet(typeof alt === 'string' ? alt : null);
    }
  };
  // Inside the tap: focus() first brings the keyboard back on iOS.
  const saveAlt = (alt: string | null) => {
    setAltSheet(undefined);
    const chain = editor.chain().focus();
    const selected = selectedMedia(editor.state);
    if (selected?.node.type.name !== 'image') {
      chain.run();

      return;
    }
    chain
      .command(({ tr }) => {
        tr.setNodeMarkup(selected.pos, undefined, { ...selected.node.attrs, alt });

        return true;
      })
      .run();
  };
  const closeAlt = () => {
    setAltSheet(undefined);
    editor.commands.focus();
  };
  const openContentsTitle = () => {
    const selected = contentsState(editor.state);
    if (selected) {
      setContentsTitle(selected.title);
    }
  };
  // Inside the tap, as the alt text's: the contents stays selected, its row there.
  const saveContentsTitle = (title: string | null) => {
    setContentsTitle(undefined);
    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => setContentsAttrs({ title })(state, dispatch))
      .run();
  };
  const closeContentsTitle = () => {
    setContentsTitle(undefined);
    editor.commands.focus();
  };
  // The picker, the type filter, the size check and the upload are the "+"
  // sheet's; only where the file goes differs.
  const pickReplacement = () => {
    const selected = selectedMedia(editor.state);
    if (selected) {
      pick(selected.node.type.name as Media, { kind: 'replace', pos: selected.pos, src: selected.node.attrs['src'] });
    }
  };
  // Written only once the upload is in, to the same block, while the editor
  // still takes edits: every change while the file travels (typed or a
  // collaborator's) moves the block, and one that replaced or removed it
  // meanwhile leaves the document as it is. Put in as the file is counted
  // off those on its way (Uploads.send), so the host hears of it once it is in.
  const replaceMedia = async (media: Media, file: File, target: Extract<PickTarget, { kind: 'replace' }>) => {
    const changes = trackChanges(editor);
    const put = (sent: SentFile) => {
      if (sent === null || editor.isDestroyed) {
        return;
      }
      if ('error' in sent) {
        setNotice(sent.error);

        return;
      }
      const { src, file: went } = sent;
      if (!editor.isEditable) {
        setNotice(t('rich-editor.not-editable-now', "This can't be edited right now."));

        return;
      }
      // Where it was, else the one block of its kind with its address, after a
      // collaborator's edit rewrote the table, list or callout around it.
      const pos = findAgain(
        editor.state.doc,
        changes,
        target.pos,
        (child) => child.type.name === media && child.attrs['src'] === target.src,
      );
      const node = pos === null ? null : editor.state.doc.nodeAt(pos);
      if (pos === null || !node) {
        setNotice(
          t('rich-editor.media-replace-changed', 'It changed while the new file uploaded, so it was left as it was.'),
        );

        return;
      }
      // The block keeps its place and width; its height follows the new file's
      // own ratio. A picture's description and title were the old picture's.
      // A file's name, size and format are those of the file that went: a
      // picture sent as a file goes cleaned, and may be smaller.
      const replaced =
        media === 'file'
          ? { src, name: went.name, size: went.size, format: went.name.split('.').pop() ?? '' }
          : media === 'video'
            ? { src, poster: null, height: null }
            : { src, height: null, ...(target.edited ? {} : { alt: null, title: null }) };
      editor
        .chain()
        .command(({ tr }) => {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...replaced });

          return true;
        })
        .run();
      setNotice(sent.done);
    };
    await uploads.send(file, media, put).finally(() => changes.stop());
  };
  replacePicture.current = (file, { pos, src }) =>
    void replaceMedia('image', file, { kind: 'replace', pos, src, edited: true });
  // The selected picture full screen, with every picture of the document.
  const viewSelectedPicture = () => {
    const selected = selectedMedia(editor.state);
    if (selected) {
      viewPicture(editor.view, selected.pos);
    }
  };
  // Only through the app's opener (host-aware links, the downloader), and
  // only an address editor-core allows: never a stored URL as it is.
  const openMedia = (download: boolean) => {
    const selected = selectedMedia(editor.state);
    const src = selected ? safeMediaSrc(selected.node.attrs['src']) : null;
    if (!selected || !src || !openUrl) {
      return;
    }
    if (!download) {
      openUrl(src, 'link');
    } else if (selected.node.type.name === 'file') {
      openUrl(src, 'file', downloadName(selected.node.attrs['name'], 'file'));
    } else {
      // No stored name: the server's own names it.
      openUrl(src, 'file');
    }
  };
  // The selection is the block: one undoable step. A carousel's slide goes
  // as its row's "Delete slide" does: the last one takes the carousel.
  const deleteMedia = () => {
    const command = slideAt(editor.state)
      ? deleting(slideDeleted, deleteSlide)
      : deleting(selectedDeleted, deleteSelection);
    editor
      .chain()
      .focus()
      .command(({ state, dispatch }) => command(state, dispatch))
      .run();
  };
  // The notice's Undo: the delete taken back, or pasted Markdown's structure
  // (use-markdown.ts). Focus goes to the editor only from the editor itself,
  // or from this button reached with Tab: it goes once the notice changes,
  // and focus would fall to the page. A tap moves none (keepFocus), so with
  // the editor's focus elsewhere (the keyboard closed, or a sheet in its
  // place) the keyboard stays down. Offered only while the editor takes
  // edits.
  const undoDelete: NoticeAction['run'] = ({ refocus }) => {
    if (editor.isEditable && (refocus ? editor.chain().focus() : editor.chain()).undo().run()) {
      setNoticeState({ text: t('rich-editor.undone', 'Action undone.'), undo: false });
    }
  };
  // The notice's button: Undo after a delete, or the action the notice came
  // with. Each says what the notice says next.
  const noticeAction: NoticeAction | null =
    notice && editable
      ? notice.undo
        ? { label: t('rich-editor.undo', 'Undo'), run: undoDelete }
        : (notice.action ?? null)
      : null;
  const runNoticeAction = () =>
    noticeAction?.run({ refocus: editor.view.hasFocus() || document.activeElement === undoButton.current });
  // On a phone, a notice with a button rides at the bottom of the screen, by
  // the thumb: above the dock, or with no dock (the keyboard down, a sheet in
  // its place) above what the page keeps there.
  const noticeBar = Boolean(noticeAction) && placement === 'keyboard';

  const dock =
    dockShown || dockWaits ? (
      <KeyboardDock
        editor={editor}
        placement={placement}
        waits={dockWaits}
        capabilities={capabilities}
        canMention={canMention}
        canInsert={canInsert}
        allowed={() => latest.current.allowedSchema()}
        onInsert={openInsert}
        onEmoji={openEmoji}
        onMore={moreItems.length > 0 ? openMore : null}
        onAi={ai.open && (() => ai.open?.(false))}
        onComment={comments.open}
        onLink={openLink}
        onOpenLink={openHref}
        chips={references.chips}
        onColors={openColors}
        onCodeLanguage={openLanguages}
        onCopyCode={copyCode}
        canFormatCode={canFormatCode}
        onBeautifyCode={() => void beautifyCode()}
        onMediaSize={sizeMedia}
        noteSettings={props.profile === 'note'}
        onCellColors={openCellColors}
        onMediaAttrs={setMediaAttributes}
        onMediaAlt={openAlt}
        onContentsTitle={openContentsTitle}
        onAddImageSlide={host.upload ? addImageSlide : null}
        pendingRow={pendingRow}
        onPendingRowShown={pendingRowShown}
        todoActions={todoActions}
        onMediaReplace={host.upload ? pickReplacement : null}
        onMediaDelete={deleteMedia}
        onEmbedDelete={deleteMedia}
        onDividerAttrs={setDividerAttributes}
        onDividerColor={openDividerColors}
        onDividerDelete={deleteMedia}
        onMediaOpen={openUrl ? openMedia : null}
        onMediaView={viewSelectedPicture}
        onPictureEdit={pictureEdit.open}
        translate={t}
      />
    ) : null;
  // Files dragged onto the editor but not its text, as on its toolbar, are
  // refused there while they go in (refuseFiles). React brings the root the
  // events of what it shows outside it too: the dock a phone keeps over the
  // keyboard, its sheets.
  const refuseStrayFiles = (event: { nativeEvent: DragEvent }) => {
    if (editor.isEditable && filesOffered()) {
      refuseFiles(event.nativeEvent);
    }
  };

  return (
    <div
      ref={outline.rootRef}
      className={`zre zre--${placement}${touch ? ' zre--touch' : ''}${outline.panel ? ' zre--outline' : comments.isPanel ? ' zre--comments' : ''}${dropping ? ' zre--drop' : ''}`}
      data-readonly={props.readOnly || undefined}
      // Those of what its sheets and panels show reach it too, as stray files do.
      onClick={(event) => openPreviewLink(event, openUrl)}
      onDragOver={refuseStrayFiles}
      onDrop={refuseStrayFiles}>
      {placement === 'inline' && (dock ?? find.bar)}
      {draftOffer && editable && (
        <DraftOfferBar
          offer={draftOffer}
          textId={draftOfferId}
          editorFocused={() => editor.view.hasFocus()}
          translate={t}
        />
      )}
      <EditorContent editor={editor} className="zre__content" />
      {/* Loaded as a mouse first comes over a note (useBlockHandle). */}
      {blockHandle}
      {counts.footer}
      {/* Notes with a mouse: over a selection, as "/" is at the caret. */}
      {!touch && props.profile === 'note' && editable && (
        <BubbleToolbar
          editor={editor}
          capabilities={capabilities}
          allowed={() => latest.current.allowedSchema()}
          onLink={() => void openLink()}
          onColors={openColors}
          todoActions={todoActions}
          onAi={ai.open && (() => ai.open?.(false))}
          onComment={comments.open}
          translate={t}
        />
      )}
      {placement === 'keyboard' && (dock ?? find.bar)}
      <div
        className={`zre__notices${noticeBar ? ' zre__notices--twinned' : noticeAction ? ' zre__notices--offering' : ''}`}>
        {/* Always in the page, so a screen reader hears each notice as it
            changes, and Tab reaches its button right after the editor. With
            the bar at the bottom of the screen, the row is seen only once
            focus is in it, and the bar goes meanwhile: one button shows at a
            time. */}
        <p className="zre__notice" role="status">
          {notice?.text}
        </p>
        {noticeAction && (
          <UndoButton
            label={noticeAction.label}
            onUndo={runNoticeAction}
            buttonRef={undoButton}
            onFocusChange={setUndoRowFocused}
          />
        )}
      </div>
      <SearchFailed menu={menu} drawn={listDrawn} translate={t} />
      {/* After the notices: Tab reaches a notice's button right after the text, then the outline. */}
      {outline.panel && outline.views && (
        <outline.views.OutlinePanel
          editor={editor}
          headings={outline.headings}
          current={outline.current}
          positions={outline.positions}
          onChoose={outline.panelGo}
          onClose={outline.panelClose}
          translate={t}
        />
      )}
      {comments.panel}
      {notice && noticeAction && noticeBar && !undoRowFocused && (
        <UndoBar text={notice.text} dockCover={keyboardCover} label={noticeAction.label} onUndo={runNoticeAction} />
      )}
      {List && listDrawn && (
        <List
          id={listId}
          menu={menu}
          // On desktop, at the caret: under the editor it could be a long note away.
          placement={placement === 'inline' && !dialog ? 'caret' : placement}
          dockCover={placement === 'keyboard' ? keyboardCover : 0}
          translate={t}
        />
      )}
      <InsertSheet
        editor={editor}
        open={sheetOpen}
        capabilities={insertable}
        canMention={canMention}
        allowed={() => latest.current.allowedSchema()}
        container={dialog ?? document.body}
        refocusAfterPick={!touch}
        coarse={touch}
        uploadHint={
          insertable.media
            ? t('rich-editor.file-size-hint', 'Files up to {{ size }}', { size: formatFileSize(maxFileSize()) })
            : null
        }
        onPick={(media, into) => pick(media, { kind: 'insert', into })}
        onEmbed={openEmbed}
        references={references.offer}
        onReference={insertReference}
        templates={templates.offered}
        onTemplates={() => templates.show(takeInsertPlace())}
        voice={voice.offered}
        onVoice={() => voice.show(takeInsertPlace())}
        startWithTable={sheetTable}
        onInsertTable={insertTable}
        onClose={() => {
          setSheetOpen(false);
          // Closed with nothing chosen: nothing to follow. A choice (a file to
          // pick, an embed's link) comes in the same tap, just before or after.
          queueMicrotask(() => {
            if (!insertPending.current) {
              stopInsertTracking();
            }
          });
        }}
        translate={t}
      />
      <ColorSheet
        editor={editor}
        open={Boolean(colorSheet)}
        target={colorSheet || 'text'}
        run={(command) =>
          colorSheet === 'cell' ? runOnTable(editor, command, colorsRefocus) : command(editor.chain().focus()).run()
        }
        container={dialog ?? document.body}
        refocus={colorsRefocus}
        onClose={() => {
          setColorSheet(false);
          if (!colorsRefocus) {
            focusTableHandle();
          }
        }}
        translate={t}
      />
      <TableSheet
        table={tableSheet ? (tableSheetState ?? null) : null}
        layout={props.profile === 'note' && props.allowedSchema() >= 2}
        onAction={actOnSheetCell}
        onClose={dismissTableSheet}
        container={dialog ?? document.body}
        translate={t}
      />
      <EmojiSheet
        open={emojiSheet}
        container={dialog ?? document.body}
        coarse={touch}
        onPick={insertEmoji}
        onClose={closeEmoji}
        translate={t}
      />
      <MoreSheet
        open={moreSheet}
        items={moreItems}
        container={dialog ?? document.body}
        onChoose={chooseMore}
        onClose={closeMore}
        translate={t}
      />
      {history.provider && history.Sheet && (
        <history.Sheet
          open={history.open}
          provider={history.provider}
          editable={editable}
          allowed={() => latest.current.allowedSchema()}
          fullScreen={placement === 'keyboard'}
          container={dialog ?? document.body}
          onRestore={history.restore}
          onClose={history.close}
          translate={t}
        />
      )}
      {/* Loaded as the outline first opens (useOutline). */}
      {outline.views && (
        <outline.views.OutlineSheet
          open={outline.sheet}
          headings={outline.headings}
          current={outline.current}
          container={dialog ?? document.body}
          onChoose={outline.sheetGo}
          onClose={outline.sheetClose}
          translate={t}
        />
      )}
      {/* Loaded as the shortcuts first open (useShortcuts). */}
      {shortcuts.views && (
        <>
          <shortcuts.views.ShortcutsSheet
            open={shortcuts.sheet === 'keys'}
            container={dialog ?? document.body}
            onClose={shortcuts.close}
            translate={t}
          />
          <shortcuts.views.TypingTipsSheet
            open={shortcuts.sheet === 'tips'}
            container={dialog ?? document.body}
            onClose={shortcuts.close}
            translate={t}
          />
        </>
      )}
      {counts.sheet}
      <CodeLanguageSheet
        open={languageSheet}
        current={codeAtCaret()?.node.attrs['language'] ?? ''}
        container={dialog ?? document.body}
        coarse={touch}
        onChoose={chooseLanguage}
        onClose={closeLanguages}
        translate={t}
      />
      <AltTextSheet
        current={altSheet}
        container={dialog ?? document.body}
        onSave={saveAlt}
        onClose={closeAlt}
        translate={t}
      />
      <TextFieldSheet
        current={contentsTitle}
        container={dialog ?? document.body}
        labels={{
          title: t('rich-editor.contents-title', 'Contents title'),
          field: t('rich-editor.contents-title-field', 'The title over the list'),
          hint: t(
            'rich-editor.contents-title-hint',
            'Left empty, the title is {{ title }}. Up to {{ count }} characters.',
            {
              title: t('rich-content.contents', 'Contents'),
              count: MAX_CONTENTS_TITLE,
            },
          ),
          remove: t('rich-editor.contents-title-remove', 'Remove title'),
          save: t('rich-editor.contents-title-save', 'Save'),
        }}
        maxLength={MAX_CONTENTS_TITLE}
        onSave={saveContentsTitle}
        onClose={closeContentsTitle}
        translate={t}
      />
      {references.view}
      {ai.view}
      {/* Loaded as the templates first open (useTemplates). */}
      {templates.view}
      {/* Loaded as the first voice note is asked for (useVoiceNotes). */}
      {voice.view}
      {pictureEdit.view}
      {comments.sheet}
      <LinkSheet
        request={linkSheet}
        container={dialog ?? document.body}
        onApply={applyLink}
        onEmbed={insertEmbed}
        onRemove={removeSheetLink}
        onClose={closeLink}
        translate={t}
      />
      {(['image', 'video', 'file'] as const).map((media) => (
        <input
          key={media}
          ref={(element) => {
            pickers.current[media] = element;
          }}
          type="file"
          hidden
          onChange={(event) => void onPicked(media, event.currentTarget)}
        />
      ))}
    </div>
  );
}
