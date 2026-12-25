import { PALETTE_COLORS, paletteToken, type ProfileCapabilities } from '@codertapsu/editor-core';
import type { ChainedCommands } from '@tiptap/core';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import { type Editor, useEditorState } from '@tiptap/react';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useState } from 'react';

import { blockTypes } from '../editor/block-types.js';
import { canLink } from '../editor/link.js';
import { chordsFor } from '../editor/shortcut-keys.js';
import { DockButton, Icon } from '../mobile/dock-button.js';
import { TodoActionButtons } from '../mobile/todo-action-buttons.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';
import type { TodoActions } from '../use-todo-actions.js';

interface BubbleToolbarProps {
  editor: Editor;
  capabilities: Readonly<ProfileCapabilities>;
  /** The newest schema the editor may write now: Turn into offers nothing past it. */
  allowed: () => number;
  /** Opens the link sheet for the selection. */
  onLink: () => void;
  /** Opens the color sheet for the selection. */
  onColors: () => void;
  /** The host's to-do actions, last, while the selection lies within one to-do; null for none. */
  todoActions: TodoActions | null;
  /** Opens AI help on the selection; null where it is not offered. */
  onAi: (() => void) | null;
  /** Comments on the selection; null where there are no comments. */
  onComment: (() => void) | null;
  translate: EditorTranslate;
}

/**
 * Whether the selection is text a mark can go on: not a picture's or a file's
 * selection (the dock's media row is theirs), not a table's cells, not in
 * code, not while an IME composes, and only while the editor (or the toolbar
 * itself) has focus. Never once the editor is destroyed: Tiptap's menu can
 * still ask, its delay after the editor took focus, and the view is not to be
 * asked anything then.
 */
const shouldShow: NonNullable<BubbleMenuProps['shouldShow']> = ({ editor, element, view, state }) => {
  const { selection } = state;
  if (editor.isDestroyed || !editor.isEditable || view.composing || selection.empty) {
    return false;
  }
  if (!(selection instanceof TextSelection || selection instanceof AllSelection)) {
    return false;
  }
  if (selection.$from.parent.type.spec.code) {
    return false;
  }
  if (!(view.hasFocus() || element.contains(document.activeElement))) {
    return false;
  }

  return state.doc.textBetween(selection.from, selection.to).length > 0;
};

/**
 * The selection toolbar on desktop notes: Turn into, Bold, Italic, Underline,
 * Strikethrough, inline code, link and colors, and AI help and a comment
 * where the host lends them, over the selected text, and the host's to-do actions where it
 * lies within one to-do. It is
 * for a mouse; the dock above the editor has all of it for a keyboard, and
 * Tab from the text reaches it too (it comes right after the text).
 *
 * Floating UI flips it under the selection where there is no room above and
 * shifts it inside the window, so it never covers the selection or leaves the
 * screen. It stays hidden while a drag is still selecting and shows where
 * the drag ends, or once a keyboard selection rests. Each button keeps the
 * selection and focus in the text; Escape in the toolbar goes back to it.
 */
export function BubbleToolbar({
  editor,
  capabilities,
  allowed,
  onLink,
  onColors,
  todoActions,
  onAi,
  onComment,
  translate: t,
}: BubbleToolbarProps) {
  const [row, setRow] = useState<'marks' | 'blocks'>('marks');
  const [dragging, setDragging] = useState(false);
  // Made once: a new one each render would make the menu dispatch an update.
  const [options] = useState<NonNullable<BubbleMenuProps['options']>>(() => ({
    placement: 'top',
    offset: 8,
    flip: { padding: 8 },
    shift: { padding: 8 },
    // A new selection starts on the marks.
    onHide: () => setRow('marks'),
  }));

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const types = blockTypes(capabilities, allowed(), t);

      return {
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        code: e.isActive('code'),
        link: e.isActive('link'),
        canLink: canLink(e),
        colored: Boolean(paletteToken(e.getAttributes('textStyle')['color'])) || e.isActive('highlight'),
        canColor: capabilities.colors && e.can().setColor(PALETTE_COLORS.red.text),
        current: types.find((type) => type.active(e))?.label ?? null,
        // Only while the row shows: each is a dry run of its command.
        types:
          row === 'blocks'
            ? types
                .filter((type) => type.active(e) || type.run(e.can().chain(), e).run())
                .map((type) => ({ id: type.id, label: type.label, icon: type.icon, active: type.active(e) }))
            : [],
      };
    },
  });

  // A drag that is still selecting hides it; it shows where the drag ends.
  useEffect(() => {
    const dom = editor.view.dom;
    const down = (event: PointerEvent) => {
      if (event.button === 0) {
        setDragging(true);
      }
    };
    const up = () => setDragging(false);
    dom.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    return () => {
      dom.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [editor]);

  const run = (command: (chain: ChainedCommands) => ChainedCommands) => {
    if (editor.isEditable) {
      command(editor.chain().focus()).run();
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      editor.commands.focus();
    }
  };
  const turnInto = t('rich-editor.turn-into', 'Turn into');
  const byId = new Map(blockTypes(capabilities, allowed(), t).map((type) => [type.id, type]));

  const marks = (
    <>
      {state.current && (
        <>
          <DockButton label={`${turnInto}: ${state.current}`} text={state.current} onPress={() => setRow('blocks')}>
            <Icon name="match_case" />
          </DockButton>
          <span className="zre-dock__divider" aria-hidden="true" />
        </>
      )}
      <DockButton
        label={t('rich-editor.bold', 'Bold')}
        keys={chordsFor('bold')}
        pressed={state.bold}
        onPress={() => run((c) => c.toggleBold())}>
        <Icon name="format_bold" />
      </DockButton>
      <DockButton
        label={t('rich-editor.italic', 'Italic')}
        keys={chordsFor('italic')}
        pressed={state.italic}
        onPress={() => run((c) => c.toggleItalic())}>
        <Icon name="format_italic" />
      </DockButton>
      <DockButton
        label={t('rich-editor.underline', 'Underline')}
        keys={chordsFor('underline')}
        pressed={state.underline}
        onPress={() => run((c) => c.toggleUnderline())}>
        <Icon name="format_underlined" />
      </DockButton>
      <DockButton
        label={t('rich-editor.strike', 'Strikethrough')}
        keys={chordsFor('strike')}
        pressed={state.strike}
        onPress={() => run((c) => c.toggleStrike())}>
        <Icon name="strikethrough_s" />
      </DockButton>
      {capabilities.code && (
        <DockButton
          label={t('rich-editor.inline-code', 'Inline code')}
          keys={chordsFor('code')}
          pressed={state.code}
          onPress={() => run((c) => c.toggleCode())}>
          <Icon name="code" />
        </DockButton>
      )}
      <span className="zre-dock__divider" aria-hidden="true" />
      <DockButton
        label={t('rich-editor.link', 'Link')}
        keys={chordsFor('link')}
        pressed={state.link}
        disabled={!state.canLink}
        disabledReason={t('rich-editor.link-unavailable', 'Links can only go in text, not code.')}
        onPress={onLink}>
        <Icon name="link" />
      </DockButton>
      {capabilities.colors && (
        <DockButton
          label={t('rich-editor.colors', 'Colors')}
          active={state.colored}
          disabled={!state.canColor}
          disabledReason={t('rich-editor.colors-unavailable', 'Colors can only go on text, not code.')}
          onPress={onColors}>
          <Icon name="format_color_text" />
        </DockButton>
      )}
      {(onAi ?? onComment) && <span className="zre-dock__divider" aria-hidden="true" />}
      {onAi && (
        <DockButton label={t('rich-editor.ai', 'Write with AI')} onPress={onAi}>
          <Icon name="auto_awesome" />
        </DockButton>
      )}
      {onComment && (
        <DockButton label={t('rich-editor.comment', 'Comment')} onPress={onComment}>
          <Icon name="add_comment" />
        </DockButton>
      )}
      {todoActions && <TodoActionButtons editor={editor} todo={todoActions} divided translate={t} />}
    </>
  );

  const blocks = (
    <>
      <DockButton label={t('rich-editor.back', 'Back')} onPress={() => setRow('marks')}>
        <Icon name="arrow_back" />
      </DockButton>
      {state.types.map((type) => (
        <DockButton
          key={type.id}
          label={type.label}
          keys={chordsFor(type.id)}
          pressed={type.active}
          onPress={() => {
            const blockType = byId.get(type.id);
            if (blockType) {
              run((c) => blockType.run(c, editor));
            }
          }}>
          <Icon name={type.icon} />
        </DockButton>
      ))}
    </>
  );

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="zreBubble"
      className="zre-bubble-menu"
      shouldShow={shouldShow}
      options={options}>
      <div
        role="toolbar"
        aria-label={t('rich-editor.selection-toolbar', 'Format selection')}
        className="zre-bubble"
        data-dragging={dragging || undefined}
        onKeyDown={onKeyDown}>
        {row === 'blocks' ? blocks : marks}
      </div>
    </BubbleMenu>
  );
}
