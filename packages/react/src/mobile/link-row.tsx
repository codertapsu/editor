import type { ChainedCommands } from '@tiptap/core';

import { linkTarget, removeLink } from '../editor/link.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

/** How much of a destination the row shows, so Edit and Remove stay on it. */
const SHOWN = 24;

/**
 * A long destination by its end, in whole names: a host's own name is
 * there, so "accounts.google.com.example.net" shows as
 * "…google.com.example.net", never as a misleading start. The button's
 * name keeps it whole.
 */
function shown(label: string): string {
  if (label.length <= SHOWN) {
    return label;
  }
  const tail = label.slice(-(SHOWN - 1));
  const whole = tail.slice(tail.indexOf('.') + 1);

  return `…${whole || tail}`;
}

interface LinkRowProps {
  href: string;
  run: (command: (chain: ChainedCommands) => ChainedCommands) => unknown;
  onOpen: (href: string) => void;
  onEdit: () => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A link's own row, with the caret in it: open it, change where it points, or
 * take it away. Open says where the link goes before it is pressed, and only
 * opens what the read view would: any other address can still be edited or
 * removed.
 */
export function LinkRow({ href, run, onOpen, onEdit, onBack, translate: t }: LinkRowProps) {
  const target = linkTarget(href);

  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      {target ? (
        <DockButton
          label={t('rich-editor.link-open-to', 'Open link to {{ destination }}', { destination: target.label })}
          text={shown(target.label)}
          onPress={() => onOpen(target.href)}>
          <Icon name="open_in_new" />
        </DockButton>
      ) : (
        <DockButton
          label={t('rich-editor.link-open', 'Open link')}
          disabled
          disabledReason={t('rich-editor.link-cannot-open', "This link can't be opened.")}
          onPress={() => undefined}>
          <Icon name="open_in_new" />
        </DockButton>
      )}
      <DockButton label={t('rich-editor.link-edit', 'Edit link')} onPress={onEdit}>
        <Icon name="edit" />
      </DockButton>
      <DockButton
        label={t('rich-editor.link-remove', 'Remove link')}
        onPress={() => {
          run(removeLink);
          onBack();
        }}>
        <Icon name="link_off" />
      </DockButton>
    </>
  );
}
