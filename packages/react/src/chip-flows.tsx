import { isIsoDate } from '@codertapsu/editor-core';
import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { Editor } from '@tiptap/react';
import type { ReactNode } from 'react';

import { chipFits } from './editor/chip-fits.js';
import { isReferenceKind } from './editor/chip-view.js';
import { dateChip } from './editor/date-chips.js';
import { findMentionOptions } from './editor/mention-options.js';
import { readReferenceItems, referenceChip } from './editor/reference-suggestion.js';
import { type ChipAtCaret, chipStillThere } from './editor/references.js';
import { SAFE_INSERT } from './editor/safe-insert.js';
import { findAgain, type TrackedChanges, trackChanges } from './editor/track-changes.js';
import { openDatePicker } from './mobile/date-picker.js';
import type { ReferenceEntry } from './mobile/insert-sheet.js';
import { ReferenceSheet, type ReferenceSheetRequest, type SheetResult } from './mobile/reference-sheet.js';
import type { EditorHost } from './models/editor-host.model.js';
import type { ReferenceKind } from './models/reference-kind.model.js';
import type { MentionSource } from './rich-editor.models.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

/** At most this many results in the search sheet, which scrolls. */
const SHEET_LIMIT = 20;

/**
 * Where a chip chosen from "+" or "/" lands: where the "+" sheet was opened,
 * or the "/query" typed for it, followed through every change since (the
 * root's insertRange). `stop` lets go of that once the chip is in, or none
 * will be.
 */
export interface ChipPlace {
  range: () => { from: number; to: number };
  stop: () => void;
}

/**
 * A chip on its way, followed through every change made meanwhile: where it
 * goes in, or the chip it takes the place of. `stop` lets go of that, once
 * the chip is in or off.
 */
type ChipPending =
  | ({ kind: 'insert' } & ChipPlace)
  | { kind: 'change'; changes: TrackedChanges; pos: number; node: ProseMirrorNode; stop: () => void };

/** What the flows read as they run: what the page lends the editor now, and where they draw. */
export interface ChipFlowsOptions {
  /** The providers, by kind. */
  host: EditorHost;
  /** Where "@" finds people: a person's chip is changed by searching them. */
  people: MentionSource | undefined;
  /** Where the sheet and the date picker's field go: the dialog the editor sits in, else <body>. */
  container: HTMLElement;
  /** The editor's language now, "vi" or "en": a day's label is stored in it. */
  locale: () => string;
  /** The notice under the editor. */
  notify: (text: string | null) => void;
  translate: EditorTranslate;
}

/**
 * What one editor's entries and chip rows do. Each runs inside the tap that
 * asks for it, where it can: a phone raises its keyboard for the sheet's
 * field, and a browser opens its date picker, only then. A chip already on
 * its way is let go of.
 */
export interface ChipFlows {
  readonly editor: Editor;
  /** An entry from "+" or "/": its search, or the date picker; the chip lands at `place`. */
  insert: (entry: ReferenceEntry, place: ChipPlace) => void;
  /** The same search that made the chip the caret is after (a day: the date picker), whose choice takes its place. */
  change: (chip: ChipAtCaret) => void;
  /** Lets go of the chip on its way: its sheet or its picker closes. */
  stop: () => void;
}

const personChip = (result: SheetResult): JSONContent => ({
  type: 'mention',
  attrs: { id: result.id, label: result.label, kind: 'user' },
});

/** The search for a kind of chip: its provider's, or the people "@" lists. Null where the host lends none. */
function sheetRequest(
  source: ReferenceKind | 'user',
  { host, people, translate }: ChipFlowsOptions,
): ReferenceSheetRequest | null {
  if (source === 'user') {
    const name = translate('rich-editor.mention', 'Mention someone');

    return people
      ? {
          title: name,
          field: name,
          icon: null,
          search: async (query) =>
            (await findMentionOptions(query, people)).map(({ id, name: label, avatar }) =>
              avatar ? { id, label, avatar } : { id, label },
            ),
        }
      : null;
  }
  const provider = host.references?.[source];
  if (!provider) {
    return null;
  }

  return {
    title:
      source === 'task'
        ? translate('rich-editor.reference-task', 'Link a task')
        : translate('rich-editor.reference-note', 'Link a note'),
    field:
      source === 'task'
        ? translate('rich-editor.reference-search-task', 'Search tasks')
        : translate('rich-editor.reference-search-note', 'Search notes'),
    icon: source === 'task' ? 'task_alt' : 'description',
    search: async (query, signal) => readReferenceItems(await provider.search(query, { signal }), SHEET_LIMIT),
  };
}

/**
 * What the chip entries in "+" and "/", and a chip's Change, do: a task, a
 * note or a person is found in the search sheet, a day in the
 * browser's own date picker. Its own chunk, loaded when one may be asked
 * for (useReferences), since most editors never link anything.
 *
 * The chip goes where its entry was started, or in place of the chip being
 * changed, followed through whatever changed meanwhile, typed or a
 * collaborator's, as an upload is (trackChanges, findAgain); and only while
 * the editor takes edits, which a notice says otherwise. A chip being
 * changed that is gone, or changed, by then is left alone. One chip is on
 * its way at a time.
 */
export function createChipFlows(
  editor: Editor,
  read: () => ChipFlowsOptions,
  show: (sheet: ReactNode) => void,
): ChipFlows {
  // The chip on its way, and how to close the date picker open for it.
  let current: ChipPending | null = null;
  let closePicker: (() => void) | null = null;
  // A key per opening: each search starts with a new sheet.
  let openings = 0;

  /** The chip on its way is in, or off: nothing to follow any more. */
  const settle = (pending: ChipPending) => {
    pending.stop();
    if (current === pending) {
      current = null;
    }
  };

  const stop = () => {
    const close = closePicker;
    closePicker = null;
    // The picker's own end settles its chip.
    close?.();
    if (current) {
      settle(current);
    }
    show(null);
  };

  const land = (pending: ChipPending, chip: JSONContent): void => {
    if (editor.isDestroyed) {
      settle(pending);

      return;
    }
    // Not into an editor that stopped taking edits meanwhile: the server would drop it.
    if (!editor.isEditable) {
      settle(pending);
      const { notify, translate } = read();
      notify(translate('rich-editor.not-editable-now', "This can't be edited right now."));

      return;
    }
    if (pending.kind === 'change') {
      const { node } = pending;
      const at = findAgain(editor.state.doc, pending.changes, pending.pos, (candidate) => candidate.eq(node));
      settle(pending);
      if (at === null) {
        return;
      }
      const next = editor.schema.nodeFromJSON(chip);
      editor
        .chain()
        .focus()
        .command(({ tr }) => {
          tr.replaceWith(at, at + node.nodeSize, next);
          tr.setSelection(TextSelection.create(tr.doc, at + next.nodeSize));

          return true;
        })
        .run();

      return;
    }
    const range = pending.range();
    settle(pending);
    // Never where a chip cannot go (code, a section's or a tab's title): the
    // place may have become one meanwhile.
    if (!chipFits(editor.state, range.from, range.to)) {
      return;
    }
    const { doc } = editor.state;
    const $from = doc.resolve(range.from);
    // A space before it after a word, and one after it, reusing one already there.
    const before = $from.parentOffset > 0 ? doc.textBetween(range.from - 1, range.from, '\n', '\ufffc') : '';
    const after = doc.resolve(range.to).nodeAfter;
    const to = after?.isText && after.text?.startsWith(' ') ? range.to + 1 : range.to;
    const space = { type: 'text', text: ' ' };
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: range.from, to },
        [...(before && !/\s/u.test(before) ? [space] : []), chip, space],
        SAFE_INSERT,
      )
      .run();
  };

  const openSheet = (source: ReferenceKind | 'user', pending: ChipPending) => {
    const options = read();
    const request = sheetRequest(source, options);
    if (!request) {
      settle(pending);

      return;
    }
    current = pending;
    openings += 1;
    show(
      <ReferenceSheet
        key={openings}
        request={request}
        container={options.container}
        onChoose={(result) => {
          show(null);
          // Inside the tap: the editor's focus brings the keyboard back on iOS.
          land(pending, source === 'user' ? personChip(result) : referenceChip(source, result));
        }}
        onClose={() => {
          stop();
          editor.commands.focus();
        }}
        translate={options.translate}
      />,
    );
  };

  /** The date picker, under the caret or the chip. */
  const pickDay = (pending: ChipPending, day: string) => {
    current = pending;
    let near: DOMRect | null = null;
    try {
      const at = editor.view.coordsAtPos(pending.kind === 'change' ? pending.pos : pending.range().from);
      near = new DOMRect(at.left, at.top, 0, at.bottom - at.top);
    } catch {
      // Not laid out (a hidden editor): the picker opens where the browser puts it.
    }
    const options = read();
    closePicker = openDatePicker(options.container, {
      value: day,
      near,
      label: options.translate('rich-editor.insert-date', 'Date'),
      onDone: (iso) => {
        closePicker = null;
        if (iso) {
          land(pending, dateChip(iso, read().locale()));
        } else {
          settle(pending);
        }
      },
    });
  };

  return {
    editor,
    insert: (entry, place) => {
      stop();
      const pending: ChipPending = { kind: 'insert', ...place };
      if (editor.isDestroyed || !editor.isEditable) {
        settle(pending);
      } else if (entry.kind === 'date') {
        pickDay(pending, '');
      } else {
        openSheet(entry.reference, pending);
      }
    },
    change: (chip) => {
      const node = chipStillThere(editor, chip);
      if (!node) {
        return;
      }
      stop();
      const changes = trackChanges(editor);
      const pending: ChipPending = { kind: 'change', changes, pos: chip.pos, node, stop: () => changes.stop() };
      if (chip.kind === 'date') {
        pickDay(pending, isIsoDate(chip.id) ? chip.id : '');
      } else {
        openSheet(isReferenceKind(chip.kind) ? chip.kind : 'user', pending);
      }
    },
    stop,
  };
}
