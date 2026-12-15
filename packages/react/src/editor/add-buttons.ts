import { Extension } from '@tiptap/core';
import { type Command, type EditorState, Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

import type { AddButtonsOptions } from '../models/add-buttons-options.model.js';

import { icon, islandButton } from './islands.js';
import { addLastStep } from './steps.js';
import { addLastTab } from './tabs.js';

type Kind = 'step' | 'tab';

const ADD: Record<Kind, (blockPos: number) => Command> = { step: addLastStep, tab: addLastTab };

/**
 * "＋ Thêm bước", or the "＋" tab named "Thêm thẻ". A press on it keeps the
 * focus where it is, as the dock's buttons do: the keyboard stays as it
 * was. Its click adds at the end of the block it ends, found from where the
 * button is now, then puts the caret in the new title. The focus stays as
 * it was: with the keyboard up, typing goes on in the new title; with it
 * down, nothing brings it up. Nothing in an editor that cannot be edited
 * now.
 */
function drawButton(view: EditorView, getPos: () => number | undefined, kind: Kind, words: string): HTMLElement {
  const add = () => {
    const pos = getPos();
    if (pos === undefined || !view.editable) {
      return;
    }
    const $end = view.state.doc.resolve(pos);
    if ($end.depth > 0) {
      ADD[kind]($end.before())(view.state, (tr) => view.dispatch(tr));
    }
  };
  let button: HTMLButtonElement;
  if (kind === 'step') {
    const mark = document.createElement('span');
    mark.className = 'zre-step-add__mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.append(icon('add'));
    const name = document.createElement('span');
    name.textContent = words;
    button = islandButton('zre-step-add', add, mark, name);
  } else {
    button = islandButton('zre-tab-add', add, icon('add'));
    button.setAttribute('aria-label', words);
  }
  // An island in the editable text, as ProseMirror makes a widget.
  button.setAttribute('contenteditable', 'false');

  return button;
}

/** The buttons of the blocks the selection is in, each at its block's end: after its last step, or last tab. */
function decorate(state: EditorState, options: AddButtonsOptions): DecorationSet {
  const { $from } = state.selection;
  const ends: { kind: Kind; end: number }[] = [];
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'steps' || name === 'tabs') {
      ends.push({ kind: name === 'steps' ? 'step' : 'tab', end: $from.end(depth) });
    }
  }
  if (ends.length === 0) {
    return DecorationSet.empty;
  }
  const offer = options.offer();
  const words = options.words();
  const widgets = ends
    .filter(({ kind }) => (kind === 'step' ? offer.steps : offer.tabs))
    .map(({ kind, end }) =>
      Decoration.widget(end, (view, getPos) => drawButton(view, getPos, kind, words[kind]), {
        // Its words in the key: a language change draws it again.
        key: `zre-add-${kind}:${words[kind]}`,
        side: 1,
        stopEvent: () => true,
        ignoreSelection: true,
      }),
    );

  return DecorationSet.create(state.doc, widgets);
}

/**
 * On touch, "＋ Thêm bước" after a steps block's last step and a "＋" tab
 * after a tabs block's last title: a finger adds one at the end in one tap,
 * where the dock's rows add one after the step or tab the caret is in. CSS
 * shows them on touch, in an editor that can be edited now.
 *
 * Decorations only (nothing written), and only while the selection is in
 * the block, as the dock's rows are for the block the caret is in. So the
 * button's island (contenteditable=false) is never between the caret and
 * what a Backspace would join it to: on Android, keyboards leave Backspace
 * to the browser, which could take the island instead. Only where the
 * profile has the block and schema 2 may be written now, as the dock's rows.
 */
export const AddButtons = Extension.create<AddButtonsOptions>({
  name: 'zreAddButtons',

  addOptions() {
    return {
      words: () => ({ step: 'Add step', tab: 'Add tab' }),
      offer: () => ({ steps: true, tabs: true }),
    };
  },

  addProseMirrorPlugins() {
    const { options } = this;

    return [
      new Plugin({
        key: new PluginKey('zreAddButtons'),
        props: { decorations: (state) => decorate(state, options) },
      }),
    ];
  },
});
