import { autoUpdate, computePosition, flip, offset, shift, size } from '@floating-ui/dom';
import { type CSSProperties, useCallback, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { type Store, useStore } from '../editor/store.js';
import { suggestionOptionId } from '../editor/suggestion-menu.js';
import type { SuggestionItem } from '../models/suggestion-item.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { Icon } from './dock-button.js';
import { followKeyboard } from './keyboard.js';
import type { DockPlacement } from './keyboard-dock.js';

// What "@" reads as days, in this chunk with the list that draws them.
export { dateChoices } from '../editor/date-choices.js';

/** A choice's name, and under it, quieter, who a person is, a task's project or a day's date with its year. */
function Words({ option: { name, detail } }: { option: SuggestionItem }) {
  return detail ? (
    <span className="zre-suggest__text">
      <span className="zre-suggest__name">{name}</span>
      <span className="zre-suggest__detail">{detail}</span>
    </span>
  ) : (
    <span className="zre-suggest__name">{name}</span>
  );
}

/** The initial shown for a person without an avatar: the given name, last in Vietnamese. */
function initialOf(name: string): string {
  const words = name.trim().split(/\s+/);

  return (words[words.length - 1] ?? '').charAt(0);
}

interface SuggestionListProps {
  /** The listbox's DOM id: the editor's textbox points at it while it is open. */
  id: string;
  menu: Store<SuggestionMenu>;
  /** On the keyboard dock (touch), under the editor (in a dialog), or at the caret (desktop). */
  placement: DockPlacement | 'caret';
  /** Height of the dock under the list, when the dock shows on the keyboard. */
  dockCover: number;
  translate: EditorTranslate;
}

/**
 * The suggestion list: members and days for "@", emoji for ":", blocks for
 * "/", tasks for "#" and notes for "[[". On
 * touch it docks just above the keyboard dock instead of floating at the
 * caret, which jumps around while the keyboard animates. With a mouse it sits
 * at the caret: under the editor it could be a long note away. Inside a
 * dialog it opens under the editor, so it stays in the dialog. A chunk of its
 * own, with what places it at the caret (loadSuggestionList).
 *
 * Focus never leaves the editor: the textbox names the list (aria-controls)
 * and its active option (aria-activedescendant), and arrows and Enter work
 * from there. A press keeps focus; the CLICK selects, so a finger that starts
 * scrolling the list never picks one by accident.
 *
 * Where "#" or "[[" could not search, a line says so in the list's place, for
 * the eye: a screen reader hears it from the editor's own status
 * (SearchFailed).
 */
export function SuggestionList({ id, menu, placement, dockCover, translate: t }: SuggestionListProps) {
  const state = useStore(menu);
  const listRef = useRef<HTMLElement | null>(null);
  const onKeyboard = placement === 'keyboard';
  const atCaret = placement === 'caret' && state.open ? state.rect : null;
  // One callback while the placement holds: on the keyboard, the list follows it.
  const attach = useCallback(
    (element: HTMLElement | null) => {
      listRef.current = element;
      const stop = onKeyboard ? followKeyboard(element) : undefined;

      return () => {
        listRef.current = null;
        stop?.();
      };
    },
    [onKeyboard],
  );

  // At the caret: under the query, above it where there is no room below,
  // kept inside the window and as tall as the room allows.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !atCaret) {
      return undefined;
    }
    const reference = { getBoundingClientRect: () => atCaret() ?? new DOMRect() };
    const place = () => {
      void computePosition(reference, list, {
        strategy: 'fixed',
        placement: 'bottom-start',
        middleware: [
          offset(6),
          flip({ padding: 8 }),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply: ({ availableHeight }) => {
              list.style.maxHeight = `${Math.max(120, Math.min(320, availableHeight))}px`;
            },
          }),
        ],
      }).then(({ x, y }) => {
        list.style.left = `${x}px`;
        list.style.top = `${y}px`;
      });
    };

    return autoUpdate(reference, list, place);
  }, [atCaret]);

  // The highlighted option stays in sight as the arrows move it.
  useLayoutEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [state.index, state.items]);

  if (!state.open) {
    return null;
  }

  const { failed } = state;
  // The line that the search failed takes the list's own place, in the same
  // element: it stands where the list stood.
  const list = (
    <ul
      id={id}
      ref={attach}
      className={`zre-suggest zre-suggest--${placement}`}
      role={failed ? 'presentation' : 'listbox'}
      aria-hidden={failed ? true : undefined}
      aria-label={
        state.kind === 'emoji'
          ? t('rich-editor.emoji', 'Emoji')
          : state.kind === 'slash'
            ? t('rich-editor.slash-menu', 'Blocks')
            : state.kind === 'task'
              ? t('rich-editor.reference-task', 'Link a task')
              : state.kind === 'note'
                ? state.mixed
                  ? t('rich-editor.reference-any', 'Link something')
                  : t('rich-editor.reference-note', 'Link a note')
                : t('rich-editor.mention', 'Mention someone')
      }
      aria-busy={state.loading || undefined}
      style={{ '--zre-dock-cover': `${dockCover}px` } as CSSProperties}>
      {failed && (
        <li className="zre-suggest__loading">
          {t('rich-editor.reference-failed', "Couldn't search right now. Check your connection.")}
        </li>
      )}
      {state.loading && state.kind === 'emoji' && (
        <li className="zre-suggest__loading" role="presentation">
          {t('rich-editor.emoji-loading', 'Loading emoji…')}
        </li>
      )}
      {state.items.map((option, index) => (
        <li
          key={option.id}
          id={suggestionOptionId(id, index)}
          className="zre-suggest__option"
          role="option"
          aria-selected={index === state.index}
          onPointerDown={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => state.select?.(option)}>
          {option.glyph ? (
            // The emoji is what a screen reader reads, by its own name in the
            // reader's language; its ":code:" is for the eye.
            <>
              <span className="zre-suggest__glyph">{option.glyph}</span>
              <span className="zre-suggest__name" aria-hidden="true">
                {option.name}
              </span>
            </>
          ) : option.icon ? (
            <>
              <span className="zre-suggest__icon" aria-hidden="true">
                <Icon name={option.icon} />
              </span>
              <Words option={option} />
            </>
          ) : (
            <>
              {option.avatar ? (
                <img className="zre-suggest__avatar" src={option.avatar} alt="" aria-hidden="true" />
              ) : (
                <span className="zre-suggest__avatar" aria-hidden="true">
                  {initialOf(option.name)}
                </span>
              )}
              <Words option={option} />
            </>
          )}
        </li>
      ))}
    </ul>
  );

  return placement === 'inline' ? list : createPortal(list, document.body);
}
