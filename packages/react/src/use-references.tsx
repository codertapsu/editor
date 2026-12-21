import { EDITOR_PROFILES, type EditorProfile } from '@codertapsu/editor-core';
import type { Editor } from '@tiptap/react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import type { ChipFlows, ChipFlowsOptions, ChipPlace } from './chip-flows.js';
import { chipIcon, chipText, isReferenceKind, knownState, opensChip, REFERENCE_KINDS } from './editor/chip-view.js';
import type { ChipActions } from './mobile/chip-row.js';
import type { ReferenceEntry, ReferenceOffer } from './mobile/insert-sheet.js';

type FlowsCode = typeof import('./chip-flows.js');
type RowCode = typeof import('./mobile/chip-row.js');

/**
 * The search sheet, the date picker, and Change (chip-flows):
 * one chunk for the page, loaded when one may soon be asked for
 * (prepareChipFlows) or on the first press, as most editors never link
 * anything. One that fails to load is asked for again on the next press.
 * Once it is here, a press runs it at once, inside the tap, where a phone
 * raises its keyboard and a browser opens its date picker.
 */
let flowsCode: FlowsCode | null = null;
let flowsLoading: Promise<FlowsCode> | null = null;

function loadFlows(): Promise<FlowsCode> {
  flowsLoading ??= import(/* webpackChunkName: "editor-chip-flows" */ './chip-flows.js').then(
    (code) => (flowsCode = code),
    (error: unknown) => {
      flowsLoading = null;
      throw error;
    },
  );

  return flowsLoading;
}

/**
 * A chip's row (mobile/chip-row.tsx), Remove in it: a chunk of its own,
 * loaded as the dock's button for a chip shows, so the tap that asks for
 * the row finds it there, as most editors never show one. One that fails to
 * load is asked for again the next time.
 */
let rowLoading: Promise<RowCode> | null = null;

function loadRow(): Promise<RowCode> {
  rowLoading ??= import(/* webpackChunkName: "editor-chip-row" */ './mobile/chip-row.js').catch((error: unknown) => {
    rowLoading = null;
    throw error;
  });

  return rowLoading;
}

/** A chip may be asked for soon (the "+" sheet open, "/" typed, a chip's row up): its code starts loading. */
export function prepareChipFlows(): void {
  if (!flowsCode) {
    loadFlows().then(undefined, () => undefined);
  }
}

interface ReferencesOptions extends ChipFlowsOptions {
  profile: EditorProfile;
}

interface References {
  /** The chips "+" and "/" offer here. */
  offer: ReferenceOffer;
  /** An entry from "+" or "/": its search, or the date picker, in the same tap; the chip lands at `place`. */
  insert: (entry: ReferenceEntry, place: ChipPlace) => void;
  /** The dock's button and row for the chip the caret is after. */
  chips: ChipActions;
  /** The search sheet is open: the dock gives way to it. */
  sheetOpen: boolean;
  /** The search sheet, where the root draws it. */
  view: ReactNode;
}

/**
 * Chips for people who type no trigger, and a chip's own row: "Link a task",
 * "Link a note" (each only where the host lends its provider) and "Date" in
 * the "+" sheet and the "/" menu; Open, Change and Remove for the chip the
 * caret is after (a tap or a click on a chip puts it there).
 *
 * What is here is what the entries and the row need to show; what they do
 * (chip-flows) loads when first wanted.
 */
export function useReferences(editor: Editor | null, options: ReferencesOptions): References {
  const latest = useRef(options);
  latest.current = options;
  const [sheet, setSheet] = useState<ReactNode>(null);
  const [Row, setRow] = useState<RowCode['ChipRow'] | null>(null);
  const flows = useRef<ChipFlows | null>(null);
  // A press waiting for the code: a newer press, or the editor going, lets go of it.
  const waiting = useRef<{ cancel: () => void } | null>(null);
  const { host, people, translate: t } = options;

  useEffect(
    () => () => {
      flows.current?.stop();
      waiting.current?.cancel();
      waiting.current = null;
    },
    [],
  );

  /** Code that cannot load (offline, say): the notice says so, and the next press tries again. */
  const unavailable = useCallback(() => {
    const { notify, translate } = latest.current;
    notify(translate('rich-editor.chip-unavailable', "Couldn't open this. Check your connection and try again."));
  }, []);
  // The same for each render: the dock asks for the row as its chip changes, not on each render.
  const row = useCallback(
    (failed: (() => void) | null) => {
      loadRow().then(
        (code) => setRow(() => code.ChipRow),
        () => {
          if (failed) {
            unavailable();
            failed();
          }
        },
      );
    },
    [unavailable],
  );

  /**
   * Does `act` with this editor's flows: at once once their code is here,
   * else once it is. `cancel` if it never is, a newer press taking over;
   * `failed` (`cancel` unless given) for code that cannot load, which the
   * notice says too.
   */
  const withFlows = (
    act: (flows: ChipFlows) => void,
    cancel: () => void = () => undefined,
    failed: () => void = cancel,
  ) => {
    waiting.current?.cancel();
    waiting.current = null;
    if (!editor) {
      cancel();

      return;
    }
    const run = (code: FlowsCode) => {
      if (flows.current?.editor !== editor) {
        flows.current?.stop();
        flows.current = code.createChipFlows(editor, () => latest.current, setSheet);
      }
      act(flows.current);
    };
    if (flowsCode) {
      run(flowsCode);

      return;
    }
    const press = { cancel };
    waiting.current = press;
    loadFlows().then(
      (code) => {
        if (waiting.current === press) {
          waiting.current = null;
          run(code);
        }
      },
      () => {
        // Offline, say: the notice says so, and the next press tries again.
        if (waiting.current === press) {
          waiting.current = null;
          failed();
          unavailable();
        }
      },
    );
  };

  /**
   * An entry whose code cannot load: from "/", the "/query" typed for it goes,
   * as every "/" command's does, where it is still there as typed; from "+",
   * there is nothing to take out.
   */
  const giveUp = (place: ChipPlace) => {
    const range = editor && !editor.isDestroyed && editor.isEditable ? place.range() : null;
    place.stop();
    if (editor && range && range.from < range.to) {
      editor.chain().deleteRange(range).run();
    }
  };

  const chips: ChipActions = {
    text: (chip) => {
      const { kind } = chip;
      const provider = isReferenceKind(kind) ? host.references?.[kind] : undefined;

      return chipText(chip, provider && isReferenceKind(kind) ? knownState(provider, kind, chip.id) : undefined, {
        noAccess: t('rich-editor.chip-no-access', 'No access'),
        locale: options.locale(),
        now: new Date(),
      });
    },
    icon: (chip) => chipIcon(chip.kind) ?? 'alternate_email',
    open: host.openReference
      ? (chip) => {
          if (opensChip(chip)) {
            latest.current.host.openReference?.({ kind: chip.kind, id: chip.id });
          }
        }
      : null,
    canChange: (chip) =>
      chip.kind === 'date' ||
      (isReferenceKind(chip.kind) ? Boolean(host.references?.[chip.kind]) : chip.kind === 'user' && Boolean(people)),
    change: (chip) => withFlows((code) => code.change(chip)),
    Row,
    row,
  };

  return {
    offer: {
      kinds: REFERENCE_KINDS.filter((kind) => Boolean(host.references?.[kind])),
      dates: EDITOR_PROFILES[options.profile].mentions,
    },
    insert: (entry, place) =>
      withFlows(
        (code) => code.insert(entry, place),
        place.stop,
        () => giveUp(place),
      ),
    chips,
    sheetOpen: sheet !== null,
    view: sheet,
  };
}
