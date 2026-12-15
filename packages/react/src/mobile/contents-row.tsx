import type { Command } from '@tiptap/pm/state';

import { deleteContents, setContentsAttrs } from '../editor/contents.js';
import { deleting } from '../editor/deleted.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { DockButton, Icon } from './dock-button.js';

interface ContentsRowProps {
  /** The selected table of contents' settings. */
  depth: 1 | 2 | 3;
  numbered: boolean;
  collapsible: boolean;
  hasTitle: boolean;
  /** Opens the sheet for its title. */
  onTitle: () => void;
  /** Runs one of its commands, only while the editor takes edits. */
  run: (command: Command) => void;
  onBack: () => void;
  translate: EditorTranslate;
}

/**
 * A selected table of contents' own row, in place of the text row:
 * deleting it first; then its title (a sheet), how deep it lists the
 * headings, numbered or not, foldable or not. Each change is one
 * transaction, and the contents stays selected, so the row stays.
 */
export function ContentsRow({
  depth,
  numbered,
  collapsible,
  hasTitle,
  onTitle,
  run,
  onBack,
  translate: t,
}: ContentsRowProps) {
  return (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={onBack}>
        <Icon name="arrow_back" />
      </DockButton>
      <DockButton
        label={t('rich-editor.contents-delete', 'Delete contents')}
        text={t('rich-editor.delete-short', 'Delete')}
        onPress={() => {
          run(deleting('contents', deleteContents));
          onBack();
        }}>
        <Icon name="delete" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton label={t('rich-editor.contents-title', 'Contents title')} active={hasTitle} onPress={onTitle}>
        <Icon name="title" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.contents-depth-1', 'Headings 1 only')}
        pressed={depth === 1}
        onPress={() => run(setContentsAttrs({ depth: 1 }))}>
        <Icon name="format_h1" />
      </DockButton>
      <DockButton
        label={t('rich-editor.contents-depth-2', 'Headings 1 and 2')}
        pressed={depth === 2}
        onPress={() => run(setContentsAttrs({ depth: 2 }))}>
        <Icon name="format_h2" />
      </DockButton>
      <DockButton
        label={t('rich-editor.contents-depth-3', 'Headings 1 to 3')}
        pressed={depth === 3}
        onPress={() => run(setContentsAttrs({ depth: 3 }))}>
        <Icon name="format_h3" />
      </DockButton>
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.contents-numbered', 'Numbered')}
        pressed={numbered}
        onPress={() => run(setContentsAttrs({ numbered: numbered ? null : true }))}>
        <Icon name="format_list_numbered" />
      </DockButton>
      <DockButton
        label={t('rich-editor.contents-collapsible', 'Can be folded')}
        pressed={collapsible}
        onPress={() => run(setContentsAttrs({ collapsible: collapsible ? null : true }))}>
        <Icon name="unfold_less" />
      </DockButton>
    </>
  );
}
