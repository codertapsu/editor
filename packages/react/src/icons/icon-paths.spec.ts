import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import { icon } from '../editor/islands.js';
import { Icon } from '../mobile/dock-button.js';
import type { IconName } from '../models/icon-name.model.js';

import { ICON_PATHS, ICON_VIEW_BOX } from './icon-paths.js';

const NAMES = Object.keys(ICON_PATHS) as IconName[];

/** A path's segments, each as its command and its end point, read back to absolute coordinates. */
function segments(d: string): { command: string; deltas: number[]; x: number; y: number }[] {
  const tokens = d.match(/[a-z]|-?(?:\d+(?:\.\d+)?|\.\d+)/gi) ?? [];
  const arity: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, q: 4, z: 0 };
  const out: { command: string; deltas: number[]; x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let command = '';
  for (let i = 0; i < tokens.length;) {
    if (/[a-z]/i.test(tokens[i])) {
      command = tokens[i++];
      if (!(command in arity)) {
        throw new Error(`unexpected command ${command}`);
      }
      if (command === 'z') {
        x = startX;
        y = startY;
        out.push({ command, deltas: [], x, y });
        continue;
      }
    }
    const deltas = tokens.slice(i, i + arity[command]).map(Number);
    i += arity[command];
    if (command === 'h') {
      x += deltas[0];
    } else if (command === 'v') {
      y += deltas[0];
    } else {
      x += deltas[deltas.length - 2];
      y += deltas[deltas.length - 1];
    }
    out.push({ command, deltas, x, y });
    if (command === 'm') {
      startX = x;
      startY = y;
      // Pairs after a moveto are linetos.
      command = 'l';
    }
  }

  return out;
}

describe("the editor's icons", () => {
  it('names each by its Material Symbols name, in order', () => {
    expect(NAMES.length).toBeGreaterThan(0);
    expect(NAMES.every((name) => /^[a-z0-9_]+$/.test(name))).toBe(true);
    expect([...NAMES].sort()).toEqual(NAMES);
    expect(ICON_VIEW_BOX).toBe('0 -960 960 960');
  });

  it("draws each in the font's em, in whole and half units, with no empty segment", () => {
    for (const name of NAMES) {
      const d = ICON_PATHS[name];
      expect([name, /^m[-\d. mhvlqz]+$/.test(d)]).toEqual([name, true]);
      for (const { command, deltas, x, y } of segments(d)) {
        expect([name, deltas.every((value) => Number.isInteger(value * 2))]).toEqual([name, true]);
        expect([name, x >= 0 && x <= 960 && y >= -960 && y <= 0]).toEqual([name, true]);
        if (command !== 'm' && command !== 'z') {
          expect([name, command, deltas.some((value) => value !== 0)]).toEqual([name, command, true]);
        }
      }
    }
  });

  it('draws the same markup in React as outside it: for the eye only, its name on it', () => {
    const element = document.createElement('div');
    const root = createRoot(element);
    for (const name of NAMES) {
      flushSync(() => root.render(createElement(Icon, { name })));
      expect(element.innerHTML).toBe(icon(name).outerHTML);
    }
    flushSync(() => root.render(createElement(Icon, { name: 'chevron_right', className: 'zre-dock__opens' })));
    expect(element.innerHTML).toBe(icon('chevron_right', 'zre-dock__opens').outerHTML);
    root.unmount();

    const drawn = icon('add');
    expect(drawn.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(drawn.getAttribute('class')).toBe('zre-icon');
    expect(drawn.getAttribute('viewBox')).toBe(ICON_VIEW_BOX);
    expect(drawn.getAttribute('aria-hidden')).toBe('true');
    expect(drawn.getAttribute('focusable')).toBe('false');
    expect(drawn.getAttribute('data-icon')).toBe('add');
    expect(drawn.textContent).toBe('');
    expect(Array.from(drawn.children, (child) => [child.localName, child.getAttribute('d')])).toEqual([
      ['path', ICON_PATHS.add],
    ]);
  });
});
