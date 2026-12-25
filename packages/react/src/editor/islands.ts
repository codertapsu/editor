/**
 * What the editor's on-block controls are built from: islands in the
 * editable text (contenteditable=false) that node views and widgets draw
 * by hand, outside React. Their events and changes are their own: the view
 * or widget that draws one stops its events (stopEvent) and ignores its
 * changes (ignoreMutation).
 */

import { ICON_PATHS, ICON_VIEW_BOX } from '../icons/icon-paths.js';
import type { IconName } from '../models/icon-name.model.js';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * An icon of the editor's set (icons/icon-paths.ts), for the eye only: the
 * markup <Icon> draws in React (mobile/dock-button.tsx).
 */
export function icon(name: IconName, className?: string): SVGSVGElement {
  const glyph = document.createElementNS(SVG, 'svg');
  glyph.setAttribute('class', className ? `zre-icon ${className}` : 'zre-icon');
  glyph.setAttribute('viewBox', ICON_VIEW_BOX);
  glyph.setAttribute('aria-hidden', 'true');
  glyph.setAttribute('focusable', 'false');
  glyph.setAttribute('data-icon', name);
  const outline = document.createElementNS(SVG, 'path');
  outline.setAttribute('d', ICON_PATHS[name]);
  glyph.append(outline);

  return glyph;
}

/**
 * One of an island's buttons. A press on it moves no focus, as the dock's
 * do: the keyboard stays as it was. Touch only (tabIndex -1): a keyboard
 * reaches the same from the dock's rows.
 */
export function islandButton(className: string, onClick: () => void, ...content: (Node | string)[]): HTMLButtonElement {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = className;
  control.tabIndex = -1;
  control.append(...content);
  const keepFocus = (event: Event) => event.preventDefault();
  control.addEventListener('pointerdown', keepFocus);
  control.addEventListener('mousedown', keepFocus);
  control.addEventListener('click', (event) => {
    event.preventDefault();
    onClick();
  });

  return control;
}

/** Changes only what differs: a live region hears every change, and an unchanged one is no change at all. */
export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

export function setAttr(element: HTMLElement, name: string, value: string): void {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

export function setHidden(element: HTMLElement, hidden: boolean): void {
  if (element.hidden !== hidden) {
    element.hidden = hidden;
  }
}
