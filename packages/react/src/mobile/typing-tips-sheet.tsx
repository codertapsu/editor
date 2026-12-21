import { useEffect, useId, useRef } from 'react';

import { EDITOR_SHORTCUTS, SHORTCUT_GROUPS, typedExample } from '../editor/shortcuts.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { SheetShell } from './sheet-shell.js';

interface TypingTipsSheetProps {
  open: boolean;
  /** Where the sheet goes: the dialog the editor sits in, so it stays inside it, else <body>. */
  container: HTMLElement;
  onClose: () => void;
  translate: EditorTranslate;
}

/**
 * The typing tips (More's "Typing tips", by touch): the typed shortcuts of
 * EDITOR_SHORTCUTS only, which a phone's keyboard types as any other, by
 * group, each with an example made of its own name ('**Bold**', '# Heading
 * 1'). Nothing to choose: focus starts on the tips themselves, so a screen
 * reader reads them from the top, and the keyboard stays down.
 */
export function TypingTipsSheet({ open, container, onClose, translate: t }: TypingTipsSheetProps) {
  const tips = useRef<HTMLDivElement>(null);
  const ids = useId();

  useEffect(() => {
    if (open) {
      tips.current?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const groups = SHORTCUT_GROUPS.map(({ group, label }) => ({
    group,
    name: t(...label),
    typed: EDITOR_SHORTCUTS.filter((shortcut) => shortcut.typed && shortcut.group === group),
  })).filter(({ typed }) => typed.length > 0);

  return (
    <SheetShell
      title={t('rich-editor.typing-tips', 'Typing tips')}
      container={container}
      onClose={onClose}
      translate={t}>
      <div ref={tips} className="zre-shortcuts zre-shortcuts--tips" tabIndex={-1}>
        <p className="zre-sheet__hint">
          {t(
            'rich-editor.typing-tips-hint',
            'Type these as you write: at the start of a line for a block, around words for a mark.',
          )}
        </p>
        {groups.map(({ group, name, typed }) => (
          <div key={group} className="zre-shortcuts__group" role="group" aria-labelledby={`${ids}-${group}`}>
            <p id={`${ids}-${group}`} className="zre-shortcuts__name">
              {name}
            </p>
            <dl className="zre-shortcuts__list">
              {typed.map((tip) => {
                const label = t(...tip.label);

                return (
                  <div key={tip.action} className="zre-shortcuts__row" data-action={tip.action}>
                    <dt>{label}</dt>
                    <dd className="zre-shortcuts__keys">
                      {tip.keys.map((keys) => (
                        <code key={keys} className="zre-shortcuts__example">
                          {typedExample(keys, label)}
                        </code>
                      ))}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ))}
      </div>
    </SheetShell>
  );
}
