import type { TocEntry } from '@codertapsu/editor-render';
import { useMemo } from 'react';

import { outlineEntries } from '../editor/outline.js';
import { type Store, useStore } from '../editor/store.js';
import type { OutlineHeading } from '../models/outline-heading.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { keepFocus } from './dock-button.js';

interface OutlineListProps {
  headings: Store<readonly OutlineHeading[]>;
  /** The heading marked as where the reader is, by its place among the headings. */
  current: Store<number | null>;
  /** An entry chosen, by its heading's place among the headings. */
  onChoose: (index: number) => void;
  /** A press leaves focus where it is (keepFocus): beside the text, the caret stays in it meanwhile. */
  keepFocus?: boolean;
  translate: EditorTranslate;
}

/**
 * The outline's entries, the panel's and the sheet's alike: nested lists of
 * buttons, indented by level as the table of contents nests them, the one
 * where the reader is marked aria-current="location". A heading with no text
 * reads "Untitled heading", set apart. With no heading, it says where they
 * will appear, as an empty table of contents does.
 */
export function OutlineList({ headings, current, onChoose, keepFocus: keep = false, translate: t }: OutlineListProps) {
  const list = useStore(headings);
  const at = useStore(current);
  const untitled = t('rich-editor.outline-untitled', 'Untitled heading');
  // Worked out again only for new headings (the store's value is new only then) or a new language:
  // not on each render, which a page that re-renders on every change asks for on every keystroke.
  const entries = useMemo(() => outlineEntries(list, untitled), [list, untitled]);

  if (entries.length === 0) {
    return <p className="zre-outline__empty">{t('rich-editor.contents-empty', 'Headings you add appear here.')}</p>;
  }

  const draw = (level: readonly TocEntry[]) => (
    // Its list style is gone with the bullets, and with it, in Safari, the list's role.
    <ol className="zre-outline__list" role="list">
      {level.map((entry) => (
        <li key={entry.index} className="zre-outline__item">
          <button
            type="button"
            className="zre-outline__entry"
            data-heading={entry.index}
            data-level={entry.level}
            data-untitled={list[entry.index]?.text === '' || undefined}
            aria-current={entry.index === at ? 'location' : undefined}
            {...(keep ? keepFocus : {})}
            onClick={() => onChoose(entry.index)}>
            {entry.text}
          </button>
          {entry.children.length > 0 && draw(entry.children)}
        </li>
      ))}
    </ol>
  );

  return draw(entries);
}
