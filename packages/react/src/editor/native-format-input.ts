import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/**
 * iOS's text callout (B, I, U) and its undo gestures (shake, three fingers)
 * arrive as `beforeinput` events that ProseMirror does not handle: left alone,
 * the browser edits the DOM itself and ProseMirror has to make sense of it.
 * Run the editor's own commands instead, so a mark from the callout is the
 * same mark as from the toolbar, and undo is the editor's history.
 */
const COMMANDS: Record<string, (chain: ReturnType<import('@tiptap/core').Editor['chain']>) => boolean> = {
  formatBold: (chain) => chain.toggleBold().run(),
  formatItalic: (chain) => chain.toggleItalic().run(),
  formatUnderline: (chain) => chain.toggleUnderline().run(),
  formatStrikeThrough: (chain) => chain.toggleStrike().run(),
  historyUndo: (chain) => chain.undo().run(),
  historyRedo: (chain) => chain.redo().run(),
};

export const NativeFormatInput = Extension.create({
  name: 'zraNativeFormatInput',

  addProseMirrorPlugins() {
    const { editor } = this;

    return [
      new Plugin({
        key: new PluginKey('zraNativeFormatInput'),
        props: {
          handleDOMEvents: {
            beforeinput: (_view, event) => {
              const command = COMMANDS[(event as InputEvent).inputType];
              if (!command || !editor.isEditable) {
                return false;
              }
              event.preventDefault();
              command(editor.chain());

              return true;
            },
          },
        },
      }),
    ];
  },
});
