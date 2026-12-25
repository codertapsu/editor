import { REFERENCE_KINDS } from '@codertapsu/editor-core';
import { type AnyExtension, Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import type { EditorHost } from '../models/editor-host.model.js';
import type { EditorNotice } from '../models/editor-notice.model.js';
import type { EditorTranslate } from '../rich-editor-i18n.js';

import { chipFits } from './chip-fits.js';
import type { chipPastedLink } from './link-chips.js';
import { trackChanges } from './track-changes.js';

export interface PastedLinksOptions {
  /** What the page lends the editor now: its providers. */
  host: () => EditorHost;
  /** The editor's words now. */
  translate: () => EditorTranslate;
  /** The notice under the editor, with its button. */
  notify: (notice: EditorNotice | null) => void;
}

/**
 * What makes a pasted link its chip (link-chips), what reads the address
 * among it: its own chunk, loaded by the first paste that may be such a
 * link, as most editors never see one. One that fails to load leaves the
 * link a link, and is asked for again by the next such paste.
 */
let linkChipsModule: Promise<typeof chipPastedLink> | null = null;
function loadLinkChips(): Promise<typeof chipPastedLink> {
  linkChipsModule ??= import(/* webpackChunkName: "editor-link-chips" */ './link-chips.js').then(
    (module) => module.chipPastedLink,
    (error: unknown) => {
      linkChipsModule = null;
      throw error;
    },
  );

  return linkChipsModule;
}

/** Whether some provider can tell which item an address points at: one with both parseUrl and resolve. */
function readsAddresses(host: EditorHost): boolean {
  return REFERENCE_KINDS.some((kind) => {
    const provider = host.references?.[kind];

    return typeof provider?.parseUrl === 'function' && typeof provider.resolve === 'function';
  });
}

/**
 * A link pasted alone, as plain text or as HTML, to a task or a note the
 * host knows the address of (a provider's parseUrl): it goes in as a link,
 * as any other, and becomes that item's chip once resolve says the reader
 * may see it, and its title (link-chips). What is here only tells, as the
 * paste goes in, whether it may be one: a word alone (spaces around it
 * aside; a chip or a picture with it reads as U+FFFC, which no address
 * holds), where a chip may go, with a provider that reads addresses. Then
 * it starts following the document at once, so the link is found again
 * after whatever changes meanwhile; what the address points at is read by
 * the rest, which loads with the first such paste. ProseMirror hands no
 * paste to an editor that takes no edits, and one over a selection links
 * the selection (the link mark's own paste, which comes first): no link of
 * the pasted address goes in then, and none becomes a chip.
 */
export function pastedLinks(options: PastedLinksOptions): AnyExtension {
  return Extension.create({
    name: 'pastedLinks',

    addProseMirrorPlugins() {
      const { editor } = this;

      return [
        new Plugin({
          key: new PluginKey('pastedLinks'),
          props: {
            handlePaste: (view, _event, slice) => {
              const { state } = view;
              const { from, to } = state.selection;
              const host = options.host();
              // Never where a chip cannot go (code, a section's or a tab's title): a link stays a link there.
              if (!readsAddresses(host) || !chipFits(state, from, to)) {
                return false;
              }
              const text = slice.content.textBetween(0, slice.content.size, '\n', '\ufffc').trim();
              if (text !== '' && !/[\s\ufffc]/u.test(text)) {
                // From before the paste goes in, which it does right after this, over what it replaces.
                const changes = trackChanges(editor);
                loadLinkChips().then(
                  (chip) => chip(editor, { text, host, at: { from, to }, changes }, options),
                  () => changes.stop(),
                );
              }

              return false;
            },
          },
        }),
      ];
    },
  });
}
