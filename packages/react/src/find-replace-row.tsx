import type { Editor } from '@tiptap/core';
import { type KeyboardEvent as ReactKeyboardEvent, useLayoutEffect, useRef, useState } from 'react';

import { replaceAll, replaceCurrent } from './editor/find-replace.js';
import type { FindSession } from './editor/find-session.js';
import { DockButton } from './mobile/dock-button.js';
import type { EditorNotice } from './models/editor-notice.model.js';
import type { EditorTranslate } from './rich-editor-i18n.js';

interface ReplaceRowProps {
  /** Named by the bar's Replace toggle, which shows it. */
  id: string;
  editor: Editor;
  session: FindSession;
  /** How many matches Replace may change: with none, there is nothing to replace. */
  count: number;
  /** Says what Replace all did, with Undo: the editor's notice. */
  notify: (notice: EditorNotice) => void;
  /** The editor's language, 'vi' or 'en': how the number replaced is written. */
  language: string;
  translate: EditorTranslate;
}

/**
 * The find bar's replace row, shown by its Replace toggle while the editor
 * takes edits: the text to put in each match's place, Replace (the current
 * match, then on to the next; Enter in the field too) and Replace all (one
 * change, one Undo, said in the editor's notice with Undo beside it). A
 * replacement keeps the marks of the first character it replaces. Its code
 * is a chunk of its own, loaded the first time Replace is pressed; the
 * field takes focus as it opens, in the same commit that draws it.
 */
export function ReplaceRow({ id, editor, session, count, notify, language, translate: t }: ReplaceRowProps) {
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');

  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  const replaceOne = () => {
    replaceCurrent(editor, session, text);
  };
  const replaceEvery = () => {
    const replaced = replaceAll(editor, session, text);
    if (replaced > 0) {
      notify({
        text: t('rich-editor.find-replaced', 'Replaced {{ count }}', {
          count: new Intl.NumberFormat(language).format(replaced),
        }),
        undo: true,
      });
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    // A keyboard still composing a word takes Enter as its own.
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      replaceOne();
    }
  };
  const fieldLabel = t('rich-editor.find-replace-field', 'Replace with');
  const replaceLabel = t('rich-editor.find-replace', 'Replace');
  const allLabel = t('rich-editor.find-replace-all', 'Replace all');

  return (
    <div id={id} className="zre-find__row zre-find__row--replace">
      <div className="zre-find__field">
        <input
          ref={field}
          className="zre-find__input"
          type="text"
          value={text}
          aria-label={fieldLabel}
          placeholder={fieldLabel}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <DockButton label={replaceLabel} text={replaceLabel} disabled={count === 0} onPress={replaceOne} />
      <DockButton label={allLabel} text={allLabel} disabled={count === 0} onPress={replaceEvery} />
    </div>
  );
}
