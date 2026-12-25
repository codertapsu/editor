import type { ProfileCapabilities } from '@codertapsu/editor-core';
import type { ChainedCommands, Editor as CoreEditor } from '@tiptap/core';
import { isInTable } from '@tiptap/pm/tables';
import type { Editor } from '@tiptap/react';
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { insertCallout } from '../editor/callout.js';
import { chipFits } from '../editor/chip-fits.js';
import { insertContents } from '../editor/contents.js';
import { insertDetails } from '../editor/details.js';
import { insertDivider } from '../editor/divider.js';
import { insertMentionTrigger } from '../editor/mention-suggestion.js';
import { referenceWords } from '../editor/reference-words.js';
import { insertSteps } from '../editor/steps.js';
import { insertTabs } from '../editor/tabs.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { type TableSize, TableSizePicker } from './table-size-picker.js';

/**
 * What a "+" item does: run an editor command, open a file picker, ask a
 * table's size, ask for a link to embed, search for something to link (a task, a note),
 * choose a day, record a voice note, or list the host's templates.
 */
export type InsertAction =
  | { kind: 'command'; run: (chain: ChainedCommands, editor: CoreEditor) => ChainedCommands }
  | { kind: 'pick'; media: 'image' | 'video' | 'file'; into?: 'carousel' }
  | { kind: 'table' }
  | { kind: 'embed' }
  | ReferenceEntry
  | { kind: 'voice' }
  | { kind: 'templates' };

/** A chip to put in: a task, a note or what else the host lends, found by a search, or a day from the date sheet. */
export type ReferenceEntry = { kind: 'reference'; reference: ReferenceKind } | { kind: 'date' };

/** The chips "+" and "/" offer: each kind whose provider the host lends, and days where "@" is. */
export interface ReferenceOffer {
  kinds: readonly ReferenceKind[];
  dates: boolean;
}

interface InsertItem {
  id: string;
  label: string;
  /** What it does, under its name; a chip's entry needs none. */
  hint?: string;
  /** The schema what it inserts needs: 2 for stack B's blocks, offered only within the ceiling. */
  schema: number;
  action: InsertAction;
}

interface InsertSheetProps {
  editor: Editor;
  open: boolean;
  capabilities: Readonly<ProfileCapabilities>;
  canMention: boolean;
  /** The newest schema the editor may write now: the sheet offers nothing past it. */
  allowed: () => number;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /** Focus the editor again after a file picker opens: with a mouse only, a phone would raise its keyboard. */
  refocusAfterPick: boolean;
  /** The upload size limit, said under the list when the sheet offers uploads. */
  uploadHint: string | null;
  /** A finger rather than a mouse: the table size grid takes taps, not hovers. */
  coarse: boolean;
  /** Opens the file picker; `into: 'carousel'` puts the picture in a new carousel, as its first slide. */
  onPick: (media: 'image' | 'video' | 'file', into?: 'carousel') => void;
  /** Asks for a link to a video or a page to embed (the link sheet). */
  onEmbed: () => void;
  /** The chips this surface offers (`offer`) and what starts one: a search, or the date sheet, in the same tap. */
  references: ReferenceOffer;
  onReference: (entry: ReferenceEntry) => void;
  /** Whether the host's templates are offered here (useTemplates), and what opens their sheet. */
  templates: boolean;
  onTemplates: () => void;
  /** Whether a voice note can be recorded here (useVoiceNotes), and what opens its sheet. */
  voice: boolean;
  onVoice: () => void;
  /** Opened by "/table": straight to the table's size. */
  startWithTable: boolean;
  /** Inserts the table where the sheet was opened, or in place of "/table". */
  onInsertTable: (size: TableSize) => void;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * What this surface can insert from the sheet, within the schema ceiling
 * (`allowed`): stack B's blocks only where the profile has them and schema 2
 * may be written; a voice note after the files, where one can be recorded
 * (`voice`); the chips `references` offers, then the host's templates where
 * they are offered (`templates`), last. Empty when there is nothing.
 */
export function insertItems(
  capabilities: Readonly<ProfileCapabilities>,
  canMention: boolean,
  allowed: number,
  t: EditorTranslate,
  references: ReferenceOffer = { kinds: [], dates: false },
  templates = false,
  voice = false,
): InsertItem[] {
  const items: Omit<InsertItem, 'schema'>[] = [];
  const newer: InsertItem[] = [];
  if (capabilities.media) {
    items.push(
      {
        id: 'image',
        label: t('rich-editor.insert-image', 'Image'),
        hint: t('rich-editor.insert-image-hint', 'From your photos or camera'),
        action: { kind: 'pick', media: 'image' },
      },
      {
        id: 'video',
        label: t('rich-editor.insert-video', 'Video'),
        hint: t('rich-editor.insert-video-hint', 'A video file'),
        action: { kind: 'pick', media: 'video' },
      },
      {
        id: 'file',
        label: t('rich-editor.insert-file', 'File'),
        hint: t('rich-editor.insert-file-hint', 'Any document, kept as a download'),
        action: { kind: 'pick', media: 'file' },
      },
    );
    if (voice) {
      items.push({
        id: 'voice',
        label: t('rich-editor.insert-voice', 'Voice note'),
        hint: t('rich-editor.insert-voice-hint', 'Records what you say'),
        action: { kind: 'voice' },
      });
    }
  }
  if (capabilities.embeds) {
    items.push({
      id: 'embed',
      label: t('rich-editor.insert-embed', 'Video or embed link'),
      hint: t('rich-editor.insert-embed-hint', 'YouTube, Vimeo, Figma, Spotify… from a link'),
      action: { kind: 'embed' },
    });
  }
  if (capabilities.tables) {
    items.push({
      id: 'table',
      label: t('rich-editor.insert-table', 'Table'),
      hint: t('rich-editor.insert-table-hint', 'Choose rows and columns; scrolls sideways on a phone'),
      action: { kind: 'table' },
    });
  }
  if (capabilities.callouts) {
    items.push({
      id: 'callout',
      label: t('rich-editor.callout', 'Callout'),
      hint: t('rich-editor.insert-callout-hint', 'A highlighted box'),
      action: { kind: 'command', run: (c) => insertCallout(c) },
    });
  }
  if (capabilities.details) {
    items.push(
      {
        id: 'details',
        label: t('rich-editor.insert-details', 'Collapsible section'),
        hint: t('rich-editor.insert-details-hint', 'A title that opens its content'),
        action: { kind: 'command', run: (c) => insertDetails(c) },
      },
      {
        id: 'divider',
        label: t('rich-editor.insert-divider', 'Divider'),
        hint: t('rich-editor.insert-divider-hint', 'A line between two parts'),
        action: { kind: 'command', run: (c) => insertDivider(c) },
      },
    );
  }
  if (capabilities.steps) {
    newer.push({
      id: 'steps',
      label: t('rich-editor.insert-steps', 'Steps'),
      hint: t('rich-editor.insert-steps-hint', 'Numbered steps, each a title over its text'),
      schema: 2,
      action: { kind: 'command', run: (c) => insertSteps(c) },
    });
  }
  if (capabilities.carousel && capabilities.media) {
    newer.push({
      id: 'carousel',
      label: t('rich-editor.insert-carousel', 'Image slider'),
      hint: t('rich-editor.insert-carousel-hint', 'Pictures to swipe through, starting with one from your photos'),
      schema: 2,
      action: { kind: 'pick', media: 'image', into: 'carousel' },
    });
  }
  if (capabilities.tabs) {
    newer.push(
      {
        id: 'tabs',
        label: t('rich-editor.insert-tabs', 'Tabs'),
        hint: t('rich-editor.insert-tabs-hint', 'Panels behind a row of titles, one shown at a time'),
        schema: 2,
        action: { kind: 'command', run: (c) => insertTabs(c, false) },
      },
      {
        id: 'code-group',
        label: t('rich-editor.insert-code-group', 'Code group'),
        hint: t('rich-editor.insert-code-group-hint', 'Code in tabs, a file name on each'),
        schema: 2,
        action: { kind: 'command', run: (c) => insertTabs(c, true) },
      },
    );
  }
  if (capabilities.tableOfContents) {
    newer.push({
      id: 'contents',
      label: t('rich-editor.insert-contents', 'Table of contents'),
      hint: t('rich-editor.insert-contents-hint', 'Lists the headings, to jump to them'),
      schema: 2,
      action: { kind: 'command', run: (c) => insertContents(c) },
    });
  }
  if (canMention) {
    items.push({
      id: 'mention',
      label: t('rich-editor.mention', 'Mention someone'),
      hint: t('rich-editor.insert-mention-hint', 'Opens the list of members'),
      action: { kind: 'command', run: (c, editor) => insertMentionTrigger(c, editor.state) },
    });
  }
  // Stack B's blocks after the others, before mentioning someone.
  const mention = items.findIndex((item) => item.id === 'mention');
  const listed: InsertItem[] = items.map((item) => ({ ...item, schema: 1 }));
  listed.splice(mention < 0 ? listed.length : mention, 0, ...newer);
  // Chips last, after mentioning someone: what links a task, a note or what else the host lends, or a day.
  for (const kind of references.kinds) {
    const { link, hint } = referenceWords(kind, t);
    listed.push({ id: kind, label: link, hint, schema: 1, action: { kind: 'reference', reference: kind } });
  }
  if (references.dates) {
    listed.push({
      id: 'date',
      label: t('rich-editor.insert-date', 'Date'),
      hint: t('rich-editor.insert-date-hint', 'Picks a day from the calendar'),
      schema: 1,
      action: { kind: 'date' },
    });
  }
  // What a template holds goes in as the editor may write it, whatever the ceiling.
  if (templates) {
    listed.push({
      id: 'templates',
      label: t('rich-editor.template-title', 'Templates'),
      hint: t('rich-editor.template-hint', 'Ready-made content to start from'),
      schema: 1,
      action: { kind: 'templates' },
    });
  }

  return listed.filter((item) => item.schema <= allowed);
}

/**
 * Keeps Tab inside a modal sheet: past its last control focus wraps to the
 * first, and Shift-Tab from the first to the last. A control for pointing only
 * (tabindex -1, the table size grid) is not part of the cycle.
 */
export function wrapTab(event: ReactKeyboardEvent, panel: HTMLElement | null): void {
  if (event.key !== 'Tab' || !panel) {
    return;
  }
  const focusable = Array.from(
    panel.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)'),
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

/**
 * Escape closes the sheet on keydown, but the app's overlays close on the
 * keyup, heard on the document (overlay.ref.ts): one press would also close the
 * bottom sheet the editor sits in, typed text and all. So the matching keyup is
 * swallowed once, at the window, before the document hears it: however long
 * the key is held. Only focus leaving the window, after which the keyup never
 * comes here, disarms it otherwise, so it cannot eat a later press.
 */
export function swallowEscapeKeyup(): void {
  const disarm = () => {
    window.removeEventListener('keyup', swallow, true);
    window.removeEventListener('blur', disarm);
  };
  const swallow = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') {
      return;
    }
    event.stopPropagation();
    disarm();
  };
  window.addEventListener('keyup', swallow, true);
  window.addEventListener('blur', disarm);
}

/**
 * Whether what has the focus is an editor with a list open (people, emoji),
 * whose Escape closes that list alone. Asked as the key goes down to it: by
 * the time it comes back up, the list is closed, and the editor has kept
 * every Escape from the browser, one for a list or not.
 */
export const listOpenAt = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[aria-activedescendant]') !== null;

/**
 * The "+" sheet. On a phone it opens with the keyboard dismissed, like Google
 * Docs. A command runs with focus() SYNCHRONOUSLY inside the tap: on iOS that
 * is the only way the keyboard comes back; one await first and it stays down.
 * A file picker opens inside the same tap too, then the upload runs after.
 * Table asks for a size first, in the same sheet; its Insert is that tap.
 *
 * A modal dialog: focus moves to the first item on open and stays inside
 * (Tab wraps), Escape closes it, and closing without a choice gives focus
 * back to the editor, in the same tap.
 */
export function InsertSheet({
  editor,
  open,
  capabilities,
  canMention,
  allowed,
  container,
  refocusAfterPick,
  uploadHint,
  coarse,
  onPick,
  onEmbed,
  references,
  onReference,
  templates,
  onTemplates,
  voice,
  onVoice,
  startWithTable,
  onInsertTable,
  onClose,
  translate: t,
}: InsertSheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'list' | 'table'>('list');
  // Back from the size: focus returns to Table, not to the top of the list.
  const backFromTable = useRef(false);

  // Each opening starts at the list, or at the table's size for "/table": before paint.
  useLayoutEffect(() => {
    if (open) {
      setView(startWithTable ? 'table' : 'list');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening: Back from the size stays on the list
  }, [open]);

  // Focus follows the view: the first item on opening, the table's Insert
  // (Enter takes the default size), and Table again on the way back.
  useEffect(() => {
    if (!open) {
      return;
    }
    const root = panel.current;
    const target =
      view === 'table'
        ? root?.querySelector<HTMLElement>('.zre-table-size__insert')
        : ((backFromTable.current ? root?.querySelector<HTMLElement>('[data-item="table"]') : null) ??
          root?.querySelector<HTMLElement>('.zre-sheet__item'));
    backFromTable.current = false;
    target?.focus({ preventScroll: true });
  }, [open, view]);

  if (!open) {
    return null;
  }

  // No table inside a table: Yoopta's cells held text only, and on a phone a
  // nested table is all but impossible to edit. No chip where none can go
  // (code, a section's or a tab's title): they hold text only.
  const inTable = isInTable(editor.state);
  const at = editor.state.selection.to;
  const chips = chipFits(editor.state, at, at);
  const items = insertItems(capabilities, canMention, allowed(), t, references, templates, voice).filter(
    (item) =>
      !(item.id === 'table' && inTable) && (chips || (item.action.kind !== 'reference' && item.action.kind !== 'date')),
  );

  const dismiss = () => {
    onClose();
    editor.commands.focus();
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      swallowEscapeKeyup();
      dismiss();

      return;
    }
    wrapTab(event, panel.current);
  };

  return createPortal(
    <div
      className="zre-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={t('rich-editor.insert', 'Insert')}
      onKeyDown={onKeyDown}>
      {/* The close button in the header is the keyboard's way out; a tap outside is the finger's. */}
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={dismiss} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          {view === 'table' && (
            <button
              type="button"
              className="zre-sheet__back"
              aria-label={t('rich-editor.back', 'Back')}
              onClick={() => {
                backFromTable.current = true;
                setView('list');
              }}>
              <Icon name="arrow_back" />
            </button>
          )}
          <strong className="zre-sheet__title">
            {view === 'table' ? t('rich-editor.insert-table', 'Table') : t('rich-editor.insert', 'Insert')}
          </strong>
          <button type="button" className="zre-sheet__close" onClick={dismiss}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        {view === 'table' ? (
          <TableSizePicker
            coarse={coarse}
            translate={t}
            onInsert={(size) => {
              onClose();
              onInsertTable(size);
            }}
          />
        ) : (
          <>
            <ul className="zre-sheet__list">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="zre-sheet__item"
                    data-item={item.id}
                    onClick={() => {
                      const { action } = item;
                      if (action.kind === 'pick') {
                        onPick(action.media, action.into);
                        onClose();
                        if (refocusAfterPick) {
                          editor.commands.focus();
                        }
                      } else if (action.kind === 'table') {
                        setView('table');
                      } else if (action.kind === 'embed') {
                        onClose();
                        onEmbed();
                      } else if (action.kind === 'reference' || action.kind === 'date') {
                        // In the same tap: a phone raises its keyboard for a search only inside one.
                        onClose();
                        onReference(action);
                      } else if (action.kind === 'voice') {
                        onClose();
                        onVoice();
                      } else if (action.kind === 'templates') {
                        onClose();
                        onTemplates();
                      } else {
                        onClose();
                        action.run(editor.chain().focus(), editor).run();
                      }
                    }}>
                    <span>{item.label}</span>
                    {item.hint && <small>{item.hint}</small>}
                  </button>
                </li>
              ))}
            </ul>
            {uploadHint && <p className="zre-sheet__hint">{uploadHint}</p>}
          </>
        )}
      </div>
    </div>,
    container,
  );
}
