import { CALLOUT_VARIANTS, type CalloutVariant } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';

import { removeCallout } from '../editor/callout.js';
import type { IconName } from '../models/icon-name.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

/**
 * How each of a callout's styles is shown in the row: each label the
 * catalog's English for its key (built-keys.spec.ts).
 */
export const VARIANTS: Readonly<Record<CalloutVariant, { icon: IconName; label: string }>> = {
  default: { icon: 'chat_bubble', label: 'Plain' },
  info: { icon: 'info', label: 'Info' },
  success: { icon: 'check_circle', label: 'Success' },
  warning: { icon: 'warning', label: 'Warning' },
  error: { icon: 'error', label: 'Error' },
};

interface CalloutRowProps {
  variant: CalloutVariant;
  run: (command: (chain: ChainedCommands) => ChainedCommands) => unknown;
  onBack: () => void;
  translate: EditorTranslate;
}

/** A callout's own row, in place of the text row: its style, and taking the text out of it. */
export function CalloutRow({ variant, run, onBack, translate: t }: CalloutRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      {CALLOUT_VARIANTS.map((value) => (
        <DockButton
          key={value}
          label={t(`rich-editor.callout-${value}`, VARIANTS[value].label)}
          pressed={variant === value}
          onPress={() => run((c) => c.updateAttributes('callout', { variant: value }))}>
          <Icon name={VARIANTS[value].icon} />
        </DockButton>
      ))}
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.callout-remove', 'Remove callout')}
        onPress={() => {
          run(removeCallout);
          onBack();
        }}>
        <Icon name="format_clear" />
      </DockButton>
    </>
  );
}
