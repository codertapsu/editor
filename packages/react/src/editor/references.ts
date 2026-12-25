import { REFERENCE_KINDS } from '@codertapsu/editor-core';
import { textLanguage } from '@codertapsu/editor-render';
import type { AnyExtension, Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';

import type { EditorHost } from '../models/editor-host.model.js';
import type { EditorNotice } from '../models/editor-notice.model.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { SuggestionMenu } from '../models/suggestion-menu.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { type StoredChip, storedChip, withChipView } from './chip-view.js';
import { pastedLinks } from './pasted-links.js';
import { createReferenceSuggestion } from './reference-suggestion.js';
import type { Store } from './store.js';

/** What "[[" lists: everything a chip may link but tasks, which "#" has for its own. */
const OTHERS = REFERENCE_KINDS.filter((kind) => kind !== 'task');

interface ChipKitOptions {
  /** What the page lends the editor now: its providers, its language, how it opens a chip's target. */
  host: () => EditorHost;
  /** The editor's words now. */
  translate: () => EditorTranslate;
  /** A chip tapped or clicked in an editable editor, the caret now after it: its row comes up. */
  pressed: () => void;
  /** The editor's suggestion list, which "#" and "[[" share with "@", ":" and "/". */
  menu: Store<SuggestionMenu>;
  /** The notice under the editor, with its button: a pasted link that became a chip offers Undo there. */
  notify: (notice: EditorNotice | null) => void;
}

/** What the editor is built with for chips, once: each piece reads the host and the words as they are when used. */
interface ChipKit {
  /** editor-core's mention node, drawn by its kind (createSchemaExtensions' `extend`). */
  mention: (mention: AnyExtension) => AnyExtension;
  /** "#" for tasks, "[[" for notes, events, projects and drawings, each live while the host lends a provider. */
  suggestions: AnyExtension[];
  /** A link pasted alone to a task or a note the host knows the address of: made its chip. */
  paste: AnyExtension;
  /** The editor's language now, "vi" or "en": what a day is read and stored in. */
  locale: () => string;
}

/**
 * The editor's chips: a person, a task, a note, what else a host lends
 * (REFERENCE_KINDS) or a day, each a mention node of its kind, and a link to
 * one of the host's own things pasted alone, which becomes its chip. Built once with the editor, so each piece reads what it
 * needs (the host's providers, the language, the words) when it is used: a
 * host that lends a provider later, or a new language, needs no new editor.
 */
export function chipKit({ host, translate, pressed, menu, notify }: ChipKitOptions): ChipKit {
  const locale = () => textLanguage(host().i18n?.locale());
  /** The kinds the host lends a provider for now, of `kinds`, in their order. */
  const lent = (kinds: readonly ReferenceKind[]) =>
    kinds.flatMap((kind): [ReferenceKind, ReferenceProvider][] => {
      const provider = host().references?.[kind];

      return provider ? [[kind, provider]] : [];
    });

  return {
    suggestions: [
      createReferenceSuggestion({ kind: 'task', providers: () => lent(['task']), menu }),
      createReferenceSuggestion({ kind: 'note', providers: () => lent(OTHERS), menu }),
    ],
    paste: pastedLinks({ host, translate, notify }),
    locale,
    mention: (mention) =>
      withChipView(mention, {
        provider: (kind) => host().references?.[kind],
        locale,
        words: () => {
          const t = translate();

          return {
            noAccess: t('rich-editor.chip-no-access', 'No access'),
            done: t('rich-editor.chip-done', 'done'),
            closed: t('rich-editor.chip-closed', 'closed'),
            overdue: t('rich-editor.chip-overdue', 'Overdue'),
          };
        },
        pressed,
        open: (reference) => host().openReference?.(reference),
        canOpen: () => typeof host().openReference === 'function',
        own: { translate, notify },
      }),
  };
}

/** The chip just before an empty selection, and where it starts. */
export interface ChipAtCaret extends StoredChip {
  pos: number;
}

/**
 * The chip the caret is directly after, which the dock offers a row for;
 * null where there is none, or the selection is not a caret.
 */
export function chipBefore(state: EditorState): ChipAtCaret | null {
  const { selection } = state;
  const node = selection.empty ? selection.$from.nodeBefore : null;
  if (node?.type.name !== 'mention') {
    return null;
  }

  return { pos: selection.from - node.nodeSize, ...storedChip(node.attrs) };
}

/**
 * The chip the caret is after now, if it is still `chip`, in an editor that
 * takes edits: a row acts only on the chip it shows. Else null.
 */
export function chipStillThere(editor: Editor, chip: ChipAtCaret): ProseMirrorNode | null {
  const now = editor.isEditable ? chipBefore(editor.state) : null;

  return now && now.pos === chip.pos && now.kind === chip.kind && now.id === chip.id
    ? editor.state.doc.nodeAt(chip.pos)
    : null;
}
