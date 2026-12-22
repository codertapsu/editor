import type { MouseEvent, PointerEvent, ReactNode } from 'react';

import { ariaKeys, formatKeys } from '../editor/key-names.js';
import { ICON_PATHS, ICON_VIEW_BOX } from '../icons/icon-paths.js';
import type { IconName } from '../models/icon-name.model.js';

// A press must not move focus: on a phone that blurs the editor, collapses the
// keyboard and drops a pending mark. The click still runs the command.
export const keepFocus = {
  onPointerDown: (event: PointerEvent) => event.preventDefault(),
  onMouseDown: (event: MouseEvent) => event.preventDefault(),
};

// What a press must still focus: a field, or it could never take a caret.
const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const outsideFields = (event: PointerEvent | MouseEvent) => {
  const target = event.target as { closest?: (selectors: string) => unknown } | null;
  if (!target?.closest?.(FIELDS)) {
    event.preventDefault();
  }
};

/**
 * keepFocus for a whole toolbar: a press between or around its buttons, on
 * its edges or a divider, moves no focus either (a phone's dock is about a
 * quarter such room). A press on a field inside it still focuses the field.
 */
export const keepFocusAround = {
  onPointerDown: (event: PointerEvent) => outsideFields(event),
  onMouseDown: (event: MouseEvent) => outsideFields(event),
};

/**
 * A toolbar button that keeps the keyboard up. The label names it for screen
 * readers and as a tooltip; `text` also shows a name, for actions an icon
 * alone would not explain. The label must contain that text.
 *
 * Unavailable, it stays focusable (aria-disabled, the press ignored): a
 * button that turns disabled under focus would drop focus out of the
 * toolbar. `disabledReason` then says why, as its tooltip and description.
 *
 * `pressed` is for a toggle (Bold). `active` only lights up a button that
 * opens something about where the caret is (a link's row): it is not a
 * toggle, so screen readers hear it from its label instead. `opens` marks
 * one that swaps in a row of more actions (a table's Row ▸), after its text.
 * `busy` marks one whose action is at work (aria-busy): its icon pulses
 * where motion is welcome.
 *
 * `keys` are the chords that do the same (chordsFor): the tooltip adds the
 * first ("Bold (Ctrl+B)", "Bold (⌘B)" on Apple's devices), and
 * aria-keyshortcuts names them all. The label, the button's name, stays as
 * it is.
 */
export function DockButton(props: {
  label: string;
  children?: ReactNode;
  text?: string;
  keys?: readonly string[] | undefined;
  opens?: boolean;
  pressed?: boolean;
  active?: boolean;
  busy?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onPress: () => void;
}) {
  const reason = props.disabled ? props.disabledReason : undefined;
  const chord = props.keys?.[0];

  return (
    <button
      type="button"
      className={props.text ? 'zre-dock__button zre-dock__button--text' : 'zre-dock__button'}
      aria-label={props.label}
      title={reason ?? (chord ? `${props.label} (${formatKeys(chord)})` : props.label)}
      aria-description={reason}
      aria-keyshortcuts={props.keys?.length ? ariaKeys(props.keys) : undefined}
      aria-pressed={props.pressed}
      data-active={props.active || undefined}
      aria-busy={props.busy || undefined}
      aria-disabled={props.disabled || undefined}
      {...keepFocus}
      onClick={props.disabled ? undefined : props.onPress}>
      {props.children}
      {props.text && (
        <span className="zre-dock__text" aria-hidden="true">
          {props.text}
        </span>
      )}
      {props.opens && <Icon name="chevron_right" className="zre-dock__opens" />}
    </button>
  );
}

/**
 * An icon of the editor's set (icons/icon-paths.ts: Material Symbols' own
 * outlines, as the app's icon font drew them): unlike Unicode symbols (⇥ ⚑ ❝)
 * it renders the same on every phone. Decorative: the button carries the name.
 * islands.ts's icon() draws the same markup outside React.
 */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      className={className ? `zre-icon ${className}` : 'zre-icon'}
      viewBox={ICON_VIEW_BOX}
      aria-hidden="true"
      focusable="false"
      data-icon={name}>
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}
