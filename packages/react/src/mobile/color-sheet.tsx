import { PALETTE, PALETTE_COLORS, type PaletteToken, paletteToken } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

import { dividerState, setDividerAttrs } from '../editor/divider.js';
import { setCellAttrs, tableState } from '../editor/table.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { swallowEscapeKeyup, wrapTab } from './insert-sheet.js';

/** Each token's name, in the labels: the catalog's English for its key (built-keys.spec.ts). */
export const NAMES: Readonly<Record<PaletteToken, string>> = {
  gray: 'Gray',
  brown: 'Brown',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
  red: 'Red',
};

interface ColorSheetProps {
  editor: Editor;
  open: boolean;
  /**
   * The selected text's color and highlight (marks); the selected cells'
   * text color and background, or the selected divider's line color
   * (schema 2).
   */
  target: 'text' | 'cell' | 'divider';
  /** Runs a choice on a focused chain: a table's through runOnTable, its repair first. */
  run: (command: (chain: ChainedCommands) => ChainedCommands) => unknown;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  /**
   * Whether closing it gives the editor focus back, so the keyboard returns
   * (as `run`'s chain does). Not from the table's sheet, which keeps the
   * keyboard down: its caller places focus.
   */
  refocus?: boolean;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * Text color and highlight: editor-core's palette, both sets in full at
 * once, a grid each of a default and the nine colors. Twenty choices of
 * 44px do not fit a phone's dock row, and half of them would sit off the
 * screen with nothing to say so.
 *
 * On a phone it opens where the keyboard was, as the "+" sheet does. A
 * choice applies to the selection and gives the editor focus back in the
 * same tap, so the keyboard returns. A choice stores the token's own value
 * (PALETTE_COLORS), which every reader draws in its theme's color, as each
 * swatch here is drawn: an "A" in the text color, a highlighted "A". The
 * current choice of each set is pressed.
 *
 * A modal dialog: focus starts on the current text color and stays inside
 * (Tab wraps). Escape, Close and a tap outside close it, giving focus back to
 * the editor.
 *
 * For table cells (schema 2), the same two grids set the selected cells'
 * own text color and background: palette tokens, stored as such, each
 * choice for every selected cell in one transaction. For a divider
 * (schema 2), one grid sets its line's color, a token, drawn as lines.
 */
export function ColorSheet({
  editor,
  open,
  target,
  run,
  container,
  refocus = true,
  onClose,
  translate: t,
}: ColorSheetProps) {
  const panel = useRef<HTMLDivElement>(null);
  const ids = useId();

  useEffect(() => {
    if (open) {
      panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const cells = target === 'cell' ? tableState(editor.state) : null;
  const divider = target === 'divider' ? dividerState(editor.state) : null;
  const textColor = divider
    ? divider.color
    : cells
      ? cells.color
      : paletteToken(editor.getAttributes('textStyle')['color']);
  // A highlight with no color draws as yellow.
  const highlight = cells
    ? cells.background
    : editor.isActive('highlight')
      ? (paletteToken(editor.getAttributes('highlight')['color']) ?? 'yellow')
      : null;
  const name = (token: PaletteToken) => t(`rich-editor.color-${token}`, NAMES[token]);
  const textSet = divider
    ? t('rich-editor.divider-color', 'Line color')
    : t('rich-editor.color-set-text', 'Text color');
  const highlightSet = cells
    ? t('rich-editor.cell-background', 'Background')
    : t('rich-editor.color-set-highlight', 'Highlight');
  const title = divider
    ? t('rich-editor.divider-color', 'Line color')
    : cells
      ? t('rich-editor.table-cell-colors', 'Cell colors')
      : t('rich-editor.colors', 'Colors');
  const setText = (token: PaletteToken | null) => (c: ChainedCommands) =>
    divider
      ? c.command(({ state, dispatch }) => setDividerAttrs({ color: token })(state, dispatch))
      : cells
        ? setCellAttrs(c, { color: token })
        : token
          ? c.setColor(PALETTE_COLORS[token].text)
          : c.unsetColor();
  const setHighlight = (token: PaletteToken | null) => (c: ChainedCommands) =>
    cells
      ? setCellAttrs(c, { background: token })
      : token
        ? c.setHighlight({ color: PALETTE_COLORS[token].highlight })
        : c.unsetHighlight();

  // Focused inside the tap (run's chain): on iOS that is what brings the keyboard back.
  const choose = (command: (chain: ChainedCommands) => ChainedCommands) => {
    onClose();
    run(command);
  };
  const dismiss = () => {
    onClose();
    if (refocus) {
      editor.commands.focus();
    }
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

  const swatch = (
    label: string,
    pressed: boolean,
    command: (chain: ChainedCommands) => ChainedCommands,
    face: ReactNode,
  ) => (
    <button
      key={label}
      type="button"
      className="zre-color-sheet__swatch"
      aria-label={label}
      aria-pressed={pressed}
      onClick={() => choose(command)}>
      {face}
    </button>
  );

  return createPortal(
    <div className="zre-sheet" role="dialog" aria-modal="true" aria-label={title} onKeyDown={onKeyDown}>
      <div className="zre-sheet__backdrop" aria-hidden="true" onClick={dismiss} />
      <div ref={panel} className="zre-sheet__panel">
        <div className="zre-sheet__header">
          <strong className="zre-sheet__title">{title}</strong>
          <button type="button" className="zre-sheet__close" onClick={dismiss}>
            {t('rich-editor.close', 'Close')}
          </button>
        </div>
        <p id={`${ids}-text`} className="zre-color-sheet__label">
          {textSet}
        </p>
        <div className="zre-color-sheet__grid" role="group" aria-labelledby={`${ids}-text`}>
          {swatch(
            divider
              ? t('rich-editor.divider-color-default', 'Default line color')
              : t('rich-editor.text-color-default', 'Default text color'),
            textColor === null,
            setText(null),
            <Icon name="format_color_reset" />,
          )}
          {PALETTE.map((token) =>
            swatch(
              divider
                ? t('rich-editor.divider-color-token', 'Line color: {{ color }}', { color: name(token) })
                : t('rich-editor.text-color', 'Text color: {{ color }}', { color: name(token) }),
              textColor === token,
              setText(token),
              divider ? (
                <span className="zre-swatch zre-swatch--text zre-swatch--line" data-swatch={token} aria-hidden="true" />
              ) : (
                <span className="zre-swatch zre-swatch--text" data-swatch={token} aria-hidden="true">
                  A
                </span>
              ),
            ),
          )}
        </div>
        {!divider && (
          <>
            <p id={`${ids}-highlight`} className="zre-color-sheet__label">
              {highlightSet}
            </p>
            <div className="zre-color-sheet__grid" role="group" aria-labelledby={`${ids}-highlight`}>
              {swatch(
                cells
                  ? t('rich-editor.cell-background-none', 'No background')
                  : t('rich-editor.highlight-none', 'No highlight'),
                highlight === null,
                setHighlight(null),
                <Icon name="ink_eraser" />,
              )}
              {PALETTE.map((token) =>
                swatch(
                  cells
                    ? t('rich-editor.cell-background-color', 'Background: {{ color }}', { color: name(token) })
                    : t('rich-editor.highlight-color', 'Highlight: {{ color }}', { color: name(token) }),
                  highlight === token,
                  setHighlight(token),
                  <span className="zre-swatch zre-swatch--highlight" data-swatch={token} aria-hidden="true">
                    A
                  </span>,
                ),
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    container,
  );
}
