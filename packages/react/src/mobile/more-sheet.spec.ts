import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { MoreItem } from '../models/more-item.model.js';

import { MoreSheet } from './more-sheet.js';

// act() flushes React's renders and effects in place.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const translate = (_key: string, english: string) => english;

describe('MoreSheet', () => {
  let host: HTMLElement;
  let container: HTMLElement;
  let root: Root;
  const items: MoreItem[] = [
    { id: 'outline', label: 'Outline', icon: 'toc', run: () => undefined },
    { id: 'info', label: 'Word count', icon: 'info', run: () => undefined },
  ];

  beforeEach(() => {
    host = document.body.appendChild(document.createElement('div'));
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    container.remove();
  });

  const render = (props: Partial<Parameters<typeof MoreSheet>[0]> = {}) =>
    act(() =>
      root.render(
        createElement(MoreSheet, {
          open: true,
          items,
          container,
          onChoose: () => undefined,
          onClose: () => undefined,
          translate,
          ...props,
        }),
      ),
    );
  const entries = () => [...container.querySelectorAll<HTMLElement>('.zre-sheet__item')];

  it('draws nothing while closed', () => {
    render({ open: false });

    expect(container.childElementCount).toBe(0);
  });

  it('lists each entry with its icon and name, focus on the first', () => {
    render();

    expect(container.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('More options');
    expect(entries().map((entry) => entry.dataset['item'])).toEqual(['outline', 'info']);
    expect(entries().map((entry) => entry.textContent)).toEqual(['Outline', 'Word count']);
    expect(entries().map((entry) => entry.querySelector('svg')?.dataset['icon'])).toEqual(['toc', 'info']);
    expect(entries()[0]?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).toBe(entries()[0]);
  });

  it('hands the entry chosen over, to close the sheet and run it', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    render({ onChoose, onClose });

    act(() => entries()[1]?.click());

    expect(onChoose).toHaveBeenCalledWith(items[1]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes with nothing chosen', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    render({ onChoose, onClose });

    act(() => container.querySelector<HTMLElement>('.zre-sheet__close')?.click());

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });
});
