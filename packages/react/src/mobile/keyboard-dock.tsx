import { calloutVariant, PALETTE_COLORS, paletteToken, type ProfileCapabilities } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { type Command, NodeSelection } from '@tiptap/pm/state';
import { type Editor, useEditorState } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { codeLanguage } from '@codertapsu/editor-render';
import { blockAt, deleteBlock, duplicateBlock, moveBlock } from '../editor/blocks.js';
import { deleting } from '../editor/deleted.js';
import { removeCallout } from '../editor/callout.js';
import { commentAt } from '../editor/comment-layer.js';
import { carouselState } from '../editor/carousel.js';
import { contentsState } from '../editor/contents.js';
import { detailsAt } from '../editor/details.js';
import { dividerState } from '../editor/divider.js';
import { changeIndent, indentState } from '../editor/indent.js';
import { canLink } from '../editor/link.js';
import { chordsFor } from '../editor/shortcut-keys.js';
import { runOnTable } from '../editor/table-repair.js';
import { embedState, mediaState } from '../editor/media.js';
import { insertMentionTrigger } from '../editor/mention-suggestion.js';
import { chipBefore } from '../editor/references.js';
import { stepState } from '../editor/steps.js';
import { tabState } from '../editor/tabs.js';
import { tableState } from '../editor/table.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import type { TodoActions } from '../use-todo-actions.js';

import { CalloutRow } from './callout-row.js';
import { CarouselRow } from './carousel-row.js';
import type { ChipActions } from './chip-row.js';
import { CodeRow } from './code-row.js';
import { ContentsRow } from './contents-row.js';
import { DetailsRow } from './details-row.js';
import { DividerRow } from './divider-row.js';
import { DockButton, Icon, keepFocusAround } from './dock-button.js';
import { EmbedRow } from './embed-row.js';
import { LinkRow } from './link-row.js';
import { type MediaSizeChoice, MediaRow } from './media-row.js';
import { followKeyboard } from './keyboard.js';
import { StepsRow } from './steps-row.js';
import { type TableDockRow, TableRows } from './table-rows.js';
import { TabsRow } from './tabs-row.js';
import { TodoActionButtons } from './todo-action-buttons.js';
import { useFollower } from './use-follower.js';

/**
 * Text alignments the Aa row offers; left is the default, stored as none.
 * Each label is the catalog's English for its key (built-keys.spec.ts).
 */
export const ALIGNMENTS = [
  { value: 'left', icon: 'format_align_left', label: 'Align left' },
  { value: 'center', icon: 'format_align_center', label: 'Align center' },
  { value: 'right', icon: 'format_align_right', label: 'Align right' },
  { value: 'justify', icon: 'format_align_justify', label: 'Justify' },
] as const;

/** The bar's height on the keyboard; the page keeps this much room for it. */
export const DOCK_HEIGHT = 56;

/** How much of a chip's words the dock's button shows, so the row's other buttons stay on screen. */
const SHOWN = 24;

/** A chip's words on its button: cut short at the end, the button's name keeping them whole. */
const shownChipText = (text: string) => (text.length > SHOWN ? `${text.slice(0, SHOWN - 1)}…` : text);

const nodeKeys = new WeakMap<ProseMirrorNode, number>();
let lastNodeKey = 0;

/**
 * A number for a node, the same for as long as the node is: ProseMirror
 * keeps a node no edit touched, wherever edits around it move it, and makes
 * a new one for a node it changed. A number, as the dock's state compares
 * what it reads by value.
 */
function nodeKey(node: ProseMirrorNode): number {
  let key = nodeKeys.get(node);
  if (key === undefined) {
    lastNodeKey += 1;
    key = lastNodeKey;
    nodeKeys.set(node, key);
  }

  return key;
}

/** On the keyboard (touch), or inline above the editor (mouse and trackpad, and inside dialogs). */
export type DockPlacement = 'keyboard' | 'inline';

/** The row the dock shows: the text row, the block types, or a block's own. */
type DockRow =
  | 'text'
  | 'blocks'
  | 'callout'
  | 'chip'
  | 'link'
  | 'code'
  | 'media'
  | 'details'
  | 'steps'
  | 'tabs'
  | 'carousel'
  | 'contents'
  | 'embed'
  | 'divider'
  | TableDockRow;

interface DockProps {
  editor: Editor;
  placement: DockPlacement;
  /** Above the text, while a sheet is open over the page: drawn as it is, and taking no press. */
  waits: boolean;
  capabilities: Readonly<ProfileCapabilities>;
  /** Members to mention exist: the @ button is offered. */
  canMention: boolean;
  /** Something the "+" sheet can insert exists for this surface. */
  canInsert: boolean;
  /** The newest schema the editor may write now: stack B's blocks' rows only from 2. */
  allowed: () => number;
  onInsert: () => void;
  /** Opens the emoji sheet. */
  onEmoji: () => void;
  /** Opens the "⋯" sheet (More options); null where the surface offers nothing there. */
  onMore: (() => void) | null;
  /** Opens AI help on the selection, or the whole text; null where it is not offered. Not in code. */
  onAi: (() => void) | null;
  /** Comments on the selected words, or opens the comments: on the words the caret is in, else all. Null for none. */
  onComment: (() => void) | null;
  /** Opens the link sheet: for the selection, the link the caret is in, or a new one. */
  onLink: () => void;
  /** Opens a link's address, the way the app opens links. */
  onOpenLink: (href: string) => void;
  /** What the chip the caret is after shows and offers: its button, and its row. */
  chips: ChipActions;
  /** Opens the color sheet: text color and highlight for the selection. */
  onColors: () => void;
  /** The code block the caret is in: opens its language sheet, copies it, beautifies it. */
  onCodeLanguage: () => void;
  onCopyCode: () => void;
  /** Whether the host's formatter takes a block in this language ('' for plain text): only then is Beautify offered. */
  canFormatCode: (language: string) => boolean;
  onBeautifyCode: () => void;
  /** The selected picture, video or file: the actions of its row. */
  onMediaSize: (size: MediaSizeChoice) => void;
  /**
   * A note's schema-2 settings, offered once schema 2 may be written: where
   * media and embeds sit, a picture's corners, a video's playback, a table's
   * borders and density, a cell's colors and vertical alignment.
   */
  noteSettings: boolean;
  /** Sets canonical attribute values on the selected media or embed: one transaction, still selected. */
  onMediaAttrs: (attrs: Readonly<Record<string, unknown>>) => void;
  onMediaAlt: () => void;
  /**
   * Opens the picker for a file in the selected one's place (a picture
   * slide's too); null without an upload service, when there is none.
   */
  onMediaReplace: (() => void) | null;
  onMediaDelete: () => void;
  onEmbedDelete: () => void;
  /** The selected divider's line or color (schema 2): canonical values, one transaction, still selected. */
  onDividerAttrs: (attrs: Readonly<Record<string, unknown>>) => void;
  /** Opens the color sheet for the selected divider's line. */
  onDividerColor: () => void;
  onDividerDelete: () => void;
  /** Opens the sheet of the selected cells' colors (schema 2). */
  onCellColors: () => void;
  /** Null when the app has no opener: media is then neither opened nor downloaded from here. */
  onMediaOpen: ((download: boolean) => void) | null;
  /** Opens the selected picture full screen, in the picture viewer, a carousel's slide too. */
  onMediaView: () => void;
  /** Crops the selected picture, or draws on it; null where its place takes no new one. */
  onPictureEdit: (() => void) | null;
  /** The selected table of contents: opens the sheet for its title. */
  onContentsTitle: () => void;
  /** A carousel's slide: opens the picker for a picture slide after it; null without an upload service. */
  onAddImageSlide: (() => void) | null;
  /**
   * A row that comes up once: a block's just inserted from "+" (a new
   * table's), the one an image slider's ⋯ asks for, or a chip's, tapped or
   * clicked; null for none.
   */
  pendingRow: 'table' | 'carousel' | 'chip' | null;
  /** The pending row is up: it is not asked for again. */
  onPendingRowShown: () => void;
  /** The host's to-do actions, right after Italic while the caret is in a to-do; null for none. */
  todoActions: TodoActions | null;
  translate: EditorTranslate;
}

/**
 * The formatting toolbar. On touch it sits on the keyboard, scrolls sideways
 * and keeps 44px targets; `Aa` swaps the row in place for block types, so
 * changing a block never closes the keyboard. In a table (where the profile
 * has tables), a Table button leads the row and swaps in the table's rows
 * the same way, as a Code options button does in a code block (where the
 * profile has code). The block-type row also duplicates, moves and deletes
 * the block the caret is in (blocks.ts). With a mouse, and inside a dialog, it sits above the editor.
 * A surface's profile decides which buttons exist.
 */
export function KeyboardDock({
  editor,
  placement,
  waits,
  capabilities,
  canMention,
  canInsert,
  allowed,
  onInsert,
  onEmoji,
  onMore,
  onAi,
  onComment,
  onLink,
  onOpenLink,
  chips,
  onColors,
  onCodeLanguage,
  onCopyCode,
  canFormatCode,
  onBeautifyCode,
  onMediaSize,
  noteSettings,
  onMediaAttrs,
  onMediaAlt,
  onMediaReplace,
  onMediaDelete,
  onEmbedDelete,
  onDividerAttrs,
  onDividerColor,
  onDividerDelete,
  onCellColors,
  onMediaOpen,
  onMediaView,
  onPictureEdit,
  onContentsTitle,
  onAddImageSlide,
  pendingRow,
  onPendingRowShown,
  todoActions,
  translate: t,
}: DockProps) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      linkHref: e.isActive('link') ? String(e.getAttributes('link')['href'] ?? '') || null : null,
      // Neither goes in code: a code block takes no mark and no alignment, inline code no other mark.
      canLink: canLink(e),
      canAlign: e.can().setTextAlign('left'),
      // Colors, as palette tokens; a highlight with no color draws as yellow.
      textColor: paletteToken(e.getAttributes('textStyle')['color']),
      highlight: e.isActive('highlight') ? (paletteToken(e.getAttributes('highlight')['color']) ?? 'yellow') : null,
      canColor: capabilities.colors && e.can().setColor(PALETTE_COLORS.red.text),
      selectionEmpty: e.state.selection.empty,
      // The caret is in words somebody commented on.
      commented: onComment !== null && commentAt(e.state, e.state.selection.from) !== null,
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      paragraph: e.isActive('paragraph') && !e.isActive('listItem') && !e.isActive('taskItem'),
      h1: e.isActive('heading', { level: 1 }),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
      callout: e.isActive('callout'),
      calloutVariant: e.isActive('callout') ? calloutVariant(e.getAttributes('callout')['variant']) : null,
      itemType: e.isActive('taskItem') ? 'taskItem' : e.isActive('listItem') ? 'listItem' : null,
      // A list item indents by nesting; other text by its indent attribute.
      ...(e.isActive('taskItem') || e.isActive('listItem')
        ? {
            canIndent: e.can().sinkListItem(e.isActive('taskItem') ? 'taskItem' : 'listItem'),
            canOutdent: e.can().liftListItem(e.isActive('taskItem') ? 'taskItem' : 'listItem'),
          }
        : indentState(e.state)),
      align: ALIGNMENTS.find(({ value }) => value !== 'left' && e.isActive({ textAlign: value }))?.value ?? 'left',
      canUndo: e.can().undo(),
      // The block the block actions act on (the list item, else the top-level block).
      hasBlock: blockAt(e.state) !== null,
      canMoveUp: moveBlock(-1)(e.state),
      canMoveDown: moveBlock(1)(e.state),
      canRedo: e.can().redo(),
      table: capabilities.tables ? tableState(e.state) : null,
      // The code block the caret is in: its stored language ('' for Plain) and whether it has code.
      codeBlockAt:
        e.state.selection.$from.parent.type.name === 'codeBlock'
          ? {
              language: String(e.state.selection.$from.parent.attrs['language'] ?? ''),
              empty: e.state.selection.$from.parent.content.size === 0,
            }
          : null,
      // The collapsible section the caret is in: whether it shows its content.
      details: capabilities.details
        ? ((section) => (section ? { open: Boolean(section.node.attrs['open']) } : null))(detailsAt(e.state))
        : null,
      // The picture, video or file selected (tapped or clicked).
      media: capabilities.media ? mediaState(e.state) : null,
      // The embed selected, likewise.
      embed: capabilities.embeds ? embedState(e.state) : null,
      // The divider selected, likewise: any profile may hold one.
      divider: dividerState(e.state),
      // A note's schema-2 settings (media, embeds, tables), once schema 2 may be written.
      settings: noteSettings && allowed() >= 2,
      // The step the caret is in (schema 2): its row only where schema 2 may be written.
      step: capabilities.steps && allowed() >= 2 ? stepState(e.state) : null,
      // The carousel slide the selection is on (schema 2), likewise.
      slide: capabilities.carousel && allowed() >= 2 ? carouselState(e.state) : null,
      // The tab the caret is in (schema 2), likewise.
      tab: capabilities.tabs && allowed() >= 2 ? tabState(e.state) : null,
      // The table of contents selected (schema 2), likewise.
      contents: capabilities.tableOfContents && allowed() >= 2 ? contentsState(e.state) : null,
      // The chip the caret is directly after: its button, and its row.
      chip: chipBefore(e.state),
      // Which block is selected whole (a tap), not where it starts: a
      // collaborator's edit above it moves it, and is no new selection.
      // Null for text.
      whole: e.state.selection instanceof NodeSelection ? nodeKey(e.state.selection.node) : null,
    }),
  });
  // The row of the block selected whole: a picture slide's is its image
  // slider's (where schema 2 may be written), any other picture's, video's or
  // file's the media row. Null for a text caret, or a block with no row here.
  const wholeRow: DockRow | null =
    state.whole === null
      ? null
      : state.media?.inCarousel && state.slide
        ? 'carousel'
        : state.media
          ? 'media'
          : state.embed
            ? 'embed'
            : state.divider
              ? 'divider'
              : state.contents
                ? 'contents'
                : null;
  const [row, setRow] = useState<DockRow>(() => pendingRow ?? wholeRow ?? 'text');
  const rowRef = useRef<HTMLDivElement>(null);
  // Each row opens at its start, Back and its main actions on screen: the
  // row before may have been scrolled to its end, and the strip keeps its
  // scroll. Before paint, so the old offset never shows.
  useLayoutEffect(() => {
    if (rowRef.current) {
      rowRef.current.scrollLeft = 0;
    }
  }, [row]);

  // A block selected whole opens its own row. Back goes to the text row,
  // which stays while that block stays selected, wherever edits move it:
  // its button there opens the row again. A row whose block the selection
  // leaves goes, below.
  useEffect(() => {
    if (wholeRow) {
      setRow(wholeRow);
    }
  }, [state.whole, wholeRow]);
  // A block just inserted from "+" asks for its row once (a new table's).
  useEffect(() => {
    if (pendingRow) {
      setRow(pendingRow);
      onPendingRowShown();
    }
  }, [pendingRow, onPendingRowShown]);

  // The caret left the table (or the table went): back to the text row.
  const tableRow =
    row !== 'text' &&
    row !== 'blocks' &&
    row !== 'callout' &&
    row !== 'chip' &&
    row !== 'link' &&
    row !== 'code' &&
    row !== 'media' &&
    row !== 'details' &&
    row !== 'steps' &&
    row !== 'tabs' &&
    row !== 'carousel' &&
    row !== 'contents' &&
    row !== 'embed' &&
    row !== 'divider';
  // Each falls back only from the row it saw: a block selected whole in the
  // same change may have opened its own row already.
  useEffect(() => {
    if (tableRow && !state.table) {
      setRow((current) => (current === row ? 'text' : current));
    }
  }, [row, tableRow, state.table]);
  // The caret left the callout, the link or the code block, or the media is
  // no longer selected (or it went): back to the text row.
  useEffect(() => {
    if (
      (row === 'callout' && !state.calloutVariant) ||
      (row === 'chip' && !state.chip) ||
      (row === 'link' && !state.linkHref) ||
      (row === 'code' && !state.codeBlockAt) ||
      (row === 'media' && !state.media) ||
      (row === 'details' && !state.details) ||
      (row === 'steps' && !state.step) ||
      (row === 'tabs' && !state.tab) ||
      (row === 'carousel' && !state.slide) ||
      (row === 'contents' && !state.contents) ||
      (row === 'embed' && !state.embed) ||
      (row === 'divider' && !state.divider)
    ) {
      setRow((current) => (current === row ? 'text' : current));
    }
  }, [
    row,
    state.calloutVariant,
    state.chip,
    state.linkHref,
    state.codeBlockAt,
    state.media,
    state.details,
    state.step,
    state.tab,
    state.slide,
    state.contents,
    state.embed,
    state.divider,
  ]);
  // A chip's row is a chunk of its own: it starts loading as the chip's
  // button shows, so the tap that asks for the row finds it there. Asked for
  // and not loading, the notice says so and the text row stays; the next
  // tap asks again.
  const { Row: ChipRow, row: loadChipRow } = chips;
  const hasChip = state.chip !== null;
  const wantsChipRow = row === 'chip';
  useEffect(() => {
    if (hasChip && !ChipRow) {
      loadChipRow(null);
    }
  }, [hasChip, ChipRow, loadChipRow]);
  useEffect(() => {
    if (wantsChipRow && !ChipRow) {
      loadChipRow(() => setRow((current) => (current === 'chip' ? 'text' : current)));
    }
  }, [wantsChipRow, ChipRow, loadChipRow]);

  const run = (command: (chain: ChainedCommands) => ChainedCommands) => command(editor.chain().focus()).run();
  // A block action, written only while the editor takes edits: one transaction each.
  const runOnBlock = (command: Command) => {
    if (editor.isEditable) {
      run((c) => c.command(({ state, dispatch }) => command(state, dispatch)));
    }
  };
  const onKeyboard = placement === 'keyboard';
  const follower = useFollower(onKeyboard ? followKeyboard : null);
  // Set on the element: React 18 knows no `inert`, and React 19 no empty one.
  const inline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (inline.current) {
      inline.current.inert = waits;
    }
  }, [waits]);
  const hasBlockRow = capabilities.headings || capabilities.quotes || capabilities.code || capabilities.callouts;

  const lists = capabilities.lists ? (
    <>
      <DockButton
        label={t('rich-editor.bullet-list', 'Bulleted list')}
        keys={chordsFor('bullet-list')}
        pressed={state.bullet}
        onPress={() => run((c) => c.toggleBulletList())}>
        <Icon name="format_list_bulleted" />
      </DockButton>
      <DockButton
        label={t('rich-editor.numbered-list', 'Numbered list')}
        keys={chordsFor('numbered-list')}
        pressed={state.ordered}
        onPress={() => run((c) => c.toggleOrderedList())}>
        <Icon name="format_list_numbered" />
      </DockButton>
      <DockButton
        label={t('rich-editor.todo-list', 'To-do list')}
        keys={chordsFor('todo-list')}
        pressed={state.task}
        onPress={() => run((c) => c.toggleTaskList())}>
        <Icon name="checklist" />
      </DockButton>
    </>
  ) : null;

  // Each block's button names the block as the "+" sheet does, so the two
  // connect; its label, which contains that name, says it opens the options.
  const blockButtons = [
    // The chip the caret is after, by its words: its row is a tap away, as a
    // tap on the chip itself brings it.
    state.chip && (
      <DockButton
        key="chip"
        label={t('rich-editor.chip-options', '{{ name }}: options', { name: chips.text(state.chip) })}
        text={shownChipText(chips.text(state.chip))}
        onPress={() => setRow('chip')}>
        <Icon name={chips.icon(state.chip)} />
      </DockButton>
    ),
    state.media && (
      <DockButton
        key="media"
        label={
          state.media.kind === 'image'
            ? t('rich-editor.media-options-image', 'Image options')
            : state.media.kind === 'video'
              ? t('rich-editor.media-options-video', 'Video options')
              : t('rich-editor.media-options-file', 'File options')
        }
        text={
          state.media.kind === 'image'
            ? t('rich-editor.insert-image', 'Image')
            : state.media.kind === 'video'
              ? t('rich-editor.insert-video', 'Video')
              : t('rich-editor.insert-file', 'File')
        }
        onPress={() => setRow('media')}>
        <Icon
          name={state.media.kind === 'image' ? 'image' : state.media.kind === 'video' ? 'videocam' : 'attach_file'}
        />
      </DockButton>
    ),
    state.embed && (
      <DockButton
        key="embed"
        label={t('rich-editor.embed-options', 'Embed options')}
        text={t('rich-editor.embed-name', 'Embed')}
        onPress={() => setRow('embed')}>
        <Icon name="web_asset" />
      </DockButton>
    ),
    state.divider && (
      <DockButton
        key="divider"
        label={t('rich-editor.divider-options', 'Divider options')}
        text={t('rich-editor.insert-divider', 'Divider')}
        onPress={() => setRow('divider')}>
        <Icon name="horizontal_rule" />
      </DockButton>
    ),
    state.table && (
      <DockButton
        key="table"
        label={t('rich-editor.table-options', 'Table options')}
        text={t('rich-editor.insert-table', 'Table')}
        onPress={() => setRow('table')}>
        <Icon name="table" />
      </DockButton>
    ),
    capabilities.code && state.codeBlockAt && (
      <DockButton
        key="code"
        label={t('rich-editor.code-options', 'Code block options')}
        text={t('rich-editor.code-block', 'Code block')}
        onPress={() => setRow('code')}>
        <Icon name="code_blocks" />
      </DockButton>
    ),
    state.details && (
      <DockButton
        key="details"
        label={t('rich-editor.details-options', 'Collapsible section options')}
        text={t('rich-editor.insert-details', 'Collapsible section')}
        onPress={() => setRow('details')}>
        <Icon name="expand_circle_down" />
      </DockButton>
    ),
    state.step && (
      <DockButton
        key="steps"
        label={t('rich-editor.step-options', 'Steps options')}
        text={t('rich-editor.insert-steps', 'Steps')}
        onPress={() => setRow('steps')}>
        <Icon name="stairs" />
      </DockButton>
    ),
    state.slide && (
      <DockButton
        key="carousel"
        label={t('rich-editor.carousel-options', 'Image slider options')}
        text={t('rich-editor.insert-carousel', 'Image slider')}
        onPress={() => setRow('carousel')}>
        <Icon name="view_carousel" />
      </DockButton>
    ),
    state.tab && (
      <DockButton
        key="tabs"
        label={
          state.tab.codeGroup
            ? t('rich-editor.code-group-options', 'Code group options')
            : t('rich-editor.tab-options', 'Tabs options')
        }
        text={
          state.tab.codeGroup ? t('rich-editor.insert-code-group', 'Code group') : t('rich-editor.insert-tabs', 'Tabs')
        }
        onPress={() => setRow('tabs')}>
        <Icon name="tab" />
      </DockButton>
    ),
    state.contents && (
      <DockButton
        key="contents"
        label={t('rich-editor.contents-options', 'Table of contents options')}
        text={t('rich-editor.insert-contents', 'Table of contents')}
        onPress={() => setRow('contents')}>
        <Icon name="toc" />
      </DockButton>
    ),
    capabilities.callouts && state.calloutVariant && (
      <DockButton
        key="callout"
        label={t('rich-editor.callout-options', 'Callout options')}
        text={t('rich-editor.callout', 'Callout')}
        onPress={() => setRow('callout')}>
        <Icon name="palette" />
      </DockButton>
    ),
  ];

  // The block's buttons; then what adds or turns a block ("+", Aa, the lists,
  // in common use), then the marks. No divider between the two: B and I then
  // stay on screen at 360px in a composer, a bottom sheet's (326px) included.
  // In a to-do, the host's actions for it come right after I, with their
  // labels: one before B would push B and I off a 360px screen, and after I
  // the first one's edge shows at the screen's, which tells that the row
  // scrolls. So does what comments on the words selected, or shows what was
  // said of those the caret is in; else it opens all of the comments, further on.
  const commentsNow = !state.selectionEmpty || state.commented;
  const comments = onComment && (
    <DockButton
      label={
        !state.selectionEmpty
          ? t('rich-editor.comment', 'Comment')
          : state.commented
            ? t('rich-editor.comments-here', 'Comments on these words')
            : t('rich-editor.comments', 'Comments')
      }
      active={state.commented}
      onPress={onComment}>
      <Icon name="add_comment" />
    </DockButton>
  );
  const textRow = (
    <>
      {blockButtons}
      {blockButtons.some(Boolean) && <span className="zre-dock__divider" aria-hidden="true" />}
      {canInsert && (
        <DockButton label={t('rich-editor.insert', 'Insert')} onPress={onInsert}>
          <Icon name="add" />
        </DockButton>
      )}
      {hasBlockRow && (
        <DockButton label={t('rich-editor.block-types', 'Block type')} onPress={() => setRow('blocks')}>
          <Icon name="match_case" />
        </DockButton>
      )}
      {lists}
      <DockButton
        label={t('rich-editor.bold', 'Bold')}
        keys={chordsFor('bold')}
        pressed={state.bold}
        onPress={() => run((c) => c.toggleBold())}>
        <Icon name="format_bold" />
      </DockButton>
      <DockButton
        label={t('rich-editor.italic', 'Italic')}
        keys={chordsFor('italic')}
        pressed={state.italic}
        onPress={() => run((c) => c.toggleItalic())}>
        <Icon name="format_italic" />
      </DockButton>
      {commentsNow && comments}
      {todoActions && <TodoActionButtons editor={editor} todo={todoActions} translate={t} />}
      <DockButton
        label={t('rich-editor.underline', 'Underline')}
        keys={chordsFor('underline')}
        pressed={state.underline}
        onPress={() => run((c) => c.toggleUnderline())}>
        <Icon name="format_underlined" />
      </DockButton>
      {/* Not a toggle: in a link it opens the link's row, so it says so (Mod-K opens the link's sheet instead). */}
      <DockButton
        label={state.linkHref ? t('rich-editor.link-options', 'Link options') : t('rich-editor.link', 'Link')}
        keys={state.linkHref ? undefined : chordsFor('link')}
        active={Boolean(state.linkHref)}
        disabled={!state.canLink}
        disabledReason={t('rich-editor.link-unavailable', 'Links can only go in text, not code.')}
        onPress={() => (state.linkHref && state.selectionEmpty ? setRow('link') : onLink())}>
        <Icon name="link" />
      </DockButton>
      <DockButton
        label={t('rich-editor.strike', 'Strikethrough')}
        keys={chordsFor('strike')}
        pressed={state.strike}
        onPress={() => run((c) => c.toggleStrike())}>
        <Icon name="strikethrough_s" />
      </DockButton>
      {capabilities.code && (
        <DockButton
          label={t('rich-editor.inline-code', 'Inline code')}
          keys={chordsFor('code')}
          pressed={state.code}
          onPress={() => run((c) => c.toggleCode())}>
          <Icon name="code" />
        </DockButton>
      )}
      {capabilities.colors && (
        <DockButton
          label={t('rich-editor.colors', 'Colors')}
          active={Boolean(state.textColor || state.highlight)}
          disabled={!state.canColor}
          disabledReason={t('rich-editor.colors-unavailable', 'Colors can only go on text, not code.')}
          onPress={onColors}>
          <Icon name="format_color_text" />
        </DockButton>
      )}
      {(capabilities.lists || capabilities.headings) && (
        <>
          <span className="zre-dock__divider" aria-hidden="true" />
          {/* Tab and Shift-Tab do the same in a list; out of one, they move focus on. */}
          <DockButton
            label={t('rich-editor.indent', 'Indent')}
            keys={state.itemType ? chordsFor('indent') : undefined}
            disabled={!state.canIndent}
            onPress={() => run((c) => (state.itemType ? c.sinkListItem(state.itemType) : changeIndent(c, 1)))}>
            <Icon name="format_indent_increase" />
          </DockButton>
          <DockButton
            label={t('rich-editor.outdent', 'Outdent')}
            keys={state.itemType ? chordsFor('outdent') : undefined}
            disabled={!state.canOutdent}
            onPress={() => run((c) => (state.itemType ? c.liftListItem(state.itemType) : changeIndent(c, -1)))}>
            <Icon name="format_indent_decrease" />
          </DockButton>
        </>
      )}
      <span className="zre-dock__divider" aria-hidden="true" />
      {onAi && !state.codeBlockAt && (
        <DockButton label={t('rich-editor.ai', 'Write with AI')} onPress={onAi}>
          <Icon name="auto_awesome" />
        </DockButton>
      )}
      {!commentsNow && comments}
      {canMention && (
        <DockButton
          label={t('rich-editor.mention', 'Mention someone')}
          onPress={() => run((c) => insertMentionTrigger(c, editor.state))}>
          <Icon name="alternate_email" />
        </DockButton>
      )}
      <DockButton label={t('rich-editor.insert-emoji', 'Insert emoji')} onPress={onEmoji}>
        <Icon name="add_reaction" />
      </DockButton>
      <DockButton
        label={t('rich-editor.undo', 'Undo')}
        keys={chordsFor('undo')}
        disabled={!state.canUndo}
        onPress={() => run((c) => c.undo())}>
        <Icon name="undo" />
      </DockButton>
      <DockButton
        label={t('rich-editor.redo', 'Redo')}
        keys={chordsFor('redo')}
        disabled={!state.canRedo}
        onPress={() => run((c) => c.redo())}>
        <Icon name="redo" />
      </DockButton>
      {onMore && (
        <DockButton label={t('rich-editor.more', 'More options')} onPress={onMore}>
          <Icon name="more_horiz" />
        </DockButton>
      )}
      {onKeyboard && (
        <DockButton label={t('rich-editor.hide-keyboard', 'Hide keyboard')} onPress={() => editor.commands.blur()}>
          <Icon name="keyboard_hide" />
        </DockButton>
      )}
    </>
  );

  const blockRow = (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={() => setRow('text')}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton
        label={t('rich-editor.paragraph', 'Text')}
        keys={chordsFor('paragraph')}
        pressed={state.paragraph}
        onPress={() => run((c) => c.setParagraph())}>
        <Icon name="format_paragraph" />
      </DockButton>
      {capabilities.headings &&
        ([1, 2, 3] as const).map((level) => (
          <DockButton
            key={level}
            label={t(`rich-editor.heading-${level}`, `Heading ${level}`)}
            keys={chordsFor(`heading-${level}`)}
            pressed={state[`h${level}`]}
            onPress={() => run((c) => c.toggleHeading({ level }))}>
            <Icon name={`format_h${level}`} />
          </DockButton>
        ))}
      {lists}
      {capabilities.quotes && (
        <DockButton
          label={t('rich-editor.quote', 'Quote')}
          keys={chordsFor('quote')}
          pressed={state.quote}
          onPress={() => run((c) => c.toggleBlockquote())}>
          <Icon name="format_quote" />
        </DockButton>
      )}
      {capabilities.code && (
        <DockButton
          label={t('rich-editor.code-block', 'Code block')}
          keys={chordsFor('code-block')}
          pressed={state.codeBlock}
          onPress={() => run((c) => c.toggleCodeBlock())}>
          <Icon name="code_blocks" />
        </DockButton>
      )}
      {capabilities.callouts && (
        <DockButton
          label={t('rich-editor.callout', 'Callout')}
          pressed={state.callout}
          onPress={() => run((c) => (state.callout ? removeCallout(c) : c.wrapIn('callout')))}>
          <Icon name="chat_info" />
        </DockButton>
      )}
      <span className="zre-dock__divider" aria-hidden="true" />
      {ALIGNMENTS.map(({ value, icon, label }) => (
        <DockButton
          key={value}
          label={t(`rich-editor.align-${value}`, label)}
          keys={chordsFor(`align-${value}`)}
          pressed={state.align === value}
          disabled={!state.canAlign}
          disabledReason={t('rich-editor.align-unavailable', 'Only text can be aligned.')}
          onPress={() => run((c) => (value === 'left' ? c.unsetTextAlign() : c.setTextAlign(value)))}>
          <Icon name={icon} />
        </DockButton>
      ))}
      {state.hasBlock && (
        <>
          <span className="zre-dock__divider" aria-hidden="true" />
          <DockButton
            label={t('rich-editor.block-duplicate', 'Duplicate block')}
            onPress={() => runOnBlock(duplicateBlock)}>
            <Icon name="library_add" />
          </DockButton>
          <DockButton
            label={t('rich-editor.block-move-up', 'Move block up')}
            keys={chordsFor('move-up')}
            disabled={!state.canMoveUp}
            onPress={() => runOnBlock(moveBlock(-1))}>
            <Icon name="arrow_upward" />
          </DockButton>
          <DockButton
            label={t('rich-editor.block-move-down', 'Move block down')}
            keys={chordsFor('move-down')}
            disabled={!state.canMoveDown}
            onPress={() => runOnBlock(moveBlock(1))}>
            <Icon name="arrow_downward" />
          </DockButton>
          <DockButton
            label={t('rich-editor.block-delete', 'Delete block')}
            onPress={() => runOnBlock(deleting('block', deleteBlock))}>
            <Icon name="delete" />
          </DockButton>
        </>
      )}
    </>
  );

  // On the keyboard, the shell follows it (followKeyboard moves it inside the
  // viewport event itself); the row inside scrolls sideways. A press on the
  // dock between or around its buttons keeps the text's focus too, and so the
  // dock and the keyboard (keepFocusAround).
  const dock = (
    <div
      ref={onKeyboard ? follower : inline}
      role="toolbar"
      aria-label={t('rich-editor.toolbar', 'Formatting')}
      className={`zre-dock zre-dock--${placement}`}
      {...keepFocusAround}>
      <div ref={rowRef} className="zre-dock__row">
        {row === 'blocks' ? (
          blockRow
        ) : row === 'chip' && state.chip && ChipRow ? (
          <ChipRow editor={editor} chip={state.chip} actions={chips} onBack={() => setRow('text')} translate={t} />
        ) : row === 'link' && state.linkHref ? (
          <LinkRow
            href={state.linkHref}
            run={run}
            onOpen={onOpenLink}
            onEdit={() => {
              setRow('text');
              onLink();
            }}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'code' && state.codeBlockAt ? (
          <CodeRow
            language={
              codeLanguage(state.codeBlockAt.language)?.label ??
              (state.codeBlockAt.language.trim() || t('rich-editor.code-plain', 'Plain text'))
            }
            empty={state.codeBlockAt.empty}
            canBeautify={canFormatCode(state.codeBlockAt.language)}
            onLanguage={onCodeLanguage}
            onCopy={onCopyCode}
            onBeautify={onBeautifyCode}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'media' && state.media ? (
          <MediaRow
            media={state.media}
            layout={state.settings}
            onSize={onMediaSize}
            onAttrs={onMediaAttrs}
            onAlt={onMediaAlt}
            onReplace={onMediaReplace}
            onOpen={onMediaOpen && state.media.src ? () => onMediaOpen(false) : null}
            onDownload={onMediaOpen && state.media.src ? () => onMediaOpen(true) : null}
            onView={state.media.kind === 'image' && state.media.src ? onMediaView : null}
            onEdit={state.media.kind === 'image' && state.media.src ? onPictureEdit : null}
            onDelete={onMediaDelete}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'details' && state.details ? (
          <DetailsRow open={state.details.open} run={runOnBlock} onBack={() => setRow('text')} translate={t} />
        ) : row === 'contents' && state.contents ? (
          <ContentsRow
            depth={state.contents.depth}
            numbered={state.contents.numbered}
            collapsible={state.contents.collapsible}
            hasTitle={state.contents.title !== null}
            onTitle={onContentsTitle}
            run={runOnBlock}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'embed' && state.embed ? (
          <EmbedRow
            embed={state.embed}
            layout={state.settings}
            onAttrs={onMediaAttrs}
            onDelete={onEmbedDelete}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'divider' && state.divider ? (
          <DividerRow
            divider={state.divider}
            layout={state.settings}
            onAttrs={onDividerAttrs}
            onColor={onDividerColor}
            onDelete={onDividerDelete}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'carousel' && state.slide ? (
          <CarouselRow
            aspect={state.slide.aspect}
            picture={state.slide.picture}
            canMoveLeft={state.slide.canMoveLeft}
            canMoveRight={state.slide.canMoveRight}
            onAddImage={onAddImageSlide}
            onChangeImage={onMediaReplace}
            onView={state.media?.kind === 'image' && state.media.src ? onMediaView : null}
            onEdit={state.media?.kind === 'image' && state.media.src ? onPictureEdit : null}
            run={runOnBlock}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'tabs' && state.tab ? (
          <TabsRow
            canMoveLeft={state.tab.canMoveLeft}
            canMoveRight={state.tab.canMoveRight}
            run={runOnBlock}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'steps' && state.step ? (
          <StepsRow
            canMoveUp={state.step.canMoveUp}
            canMoveDown={state.step.canMoveDown}
            run={runOnBlock}
            onBack={() => setRow('text')}
            translate={t}
          />
        ) : row === 'callout' && state.calloutVariant ? (
          <CalloutRow variant={state.calloutVariant} run={run} onBack={() => setRow('text')} translate={t} />
        ) : tableRow && state.table ? (
          <TableRows
            row={row}
            table={state.table}
            layout={state.settings}
            onCellColors={onCellColors}
            run={(command) => runOnTable(editor, command)}
            onRow={setRow}
            translate={t}
          />
        ) : (
          textRow
        )}
      </div>
    </div>
  );

  // Fixed to the keyboard: portaled, so no transformed ancestor breaks `position: fixed`.
  return onKeyboard ? createPortal(dock, document.body) : dock;
}
