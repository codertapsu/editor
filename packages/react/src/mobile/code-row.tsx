import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface CodeRowProps {
  /** The block's language as shown: its name, Plain text, or a stored name not in CODE_LANGUAGES. */
  language: string;
  empty: boolean;
  /** The host's formatter takes the block's language: only then is Beautify offered. */
  canBeautify: boolean;
  onLanguage: () => void;
  onCopy: () => void;
  onBeautify: () => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A code block's own row, in place of the text row: its language (the
 * language sheet), copying the code, and Beautify for the languages the
 * host's formatter takes. The language shows on its button, so it is read
 * without opening anything.
 */
export function CodeRow({
  language,
  empty,
  canBeautify,
  onLanguage,
  onCopy,
  onBeautify,
  onBack,
  translate: t,
}: CodeRowProps) {
  const emptyReason = t('rich-editor.code-empty', 'This code block is empty.');

  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton
        label={t('rich-editor.code-language', 'Language: {{ language }}', { language })}
        text={language}
        onPress={onLanguage}>
        <Icon name="code" />
      </DockButton>
      <DockButton
        label={t('rich-editor.code-copy', 'Copy code')}
        disabled={empty}
        disabledReason={emptyReason}
        onPress={onCopy}>
        <Icon name="content_copy" />
      </DockButton>
      {canBeautify && (
        <DockButton
          label={t('rich-editor.code-beautify', 'Beautify code')}
          disabled={empty}
          disabledReason={emptyReason}
          onPress={onBeautify}>
          <Icon name="auto_fix_high" />
        </DockButton>
      )}
    </>
  );
}
