import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/** On the change a press on a to-do's box makes: where its item is. */
export const TODO_PRESSED = 'zreTodoPressed';

/**
 * Ticking a to-do must not open the keyboard. Tiptap's TaskItem toggles through
 * `editor.chain().focus()`, and on iOS and Android focus() focuses the editor
 * synchronously, so tapping a checkbox while just reading pops the keyboard up.
 *
 * This catches the checkbox's `change` on the way down (capture phase, before
 * TaskItem's own listener) and sets `checked` without touching focus or the
 * selection. The native checkbox has already toggled, so DOM and doc agree.
 * Ported from the editor-core device bench, where it passed on Android.
 */
export const TaskToggleWithoutFocus = Extension.create({
  name: 'zraTaskToggleWithoutFocus',

  addProseMirrorPlugins() {
    const { editor } = this;

    return [
      new Plugin({
        key: new PluginKey('zraTaskToggleWithoutFocus'),
        view: (view) => {
          const onChange = (event: Event) => {
            const box = event.target;
            if (!(box instanceof HTMLInputElement) || box.type !== 'checkbox') {
              return;
            }

            // TaskItem's node view: <li><label><input/>…</label><div>content</div></li>
            const item = box.parentElement?.parentElement;
            const content = item?.lastElementChild;
            if (!item || item.tagName !== 'LI' || !content || !view.dom.contains(item)) {
              return;
            }

            const $start = view.state.doc.resolve(view.posAtDOM(content, 0));
            const node = $start.parent;
            if (node.type.name !== 'taskItem') {
              return;
            }

            event.stopPropagation();
            if (!editor.isEditable) {
              box.checked = !box.checked;

              return;
            }
            const pos = $start.before();
            view.dispatch(
              view.state.tr
                .setNodeMarkup(pos, undefined, { ...node.attrs, checked: box.checked })
                .setMeta(TODO_PRESSED, pos),
            );
          };

          view.dom.addEventListener('change', onChange, true);

          return { destroy: () => view.dom.removeEventListener('change', onChange, true) };
        },
      }),
    ];
  },
});
