import { linkHref } from '@codertapsu/editor-core';
import { type Editor, type EditorEvents, getMarkRange, type Range } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import type { Fragment, Node as ProseMirrorNode } from '@tiptap/pm/model';

import type { EditorHost } from '../models/editor-host.model.js';
import type { ReferenceKind } from '../models/reference-kind.model.js';
import type { ReferenceProvider } from '../models/reference-provider.model.js';
import type { ReferenceState } from '../models/reference-state.model.js';

import { chipFits } from './chip-fits.js';
import { REFERENCE_KINDS } from './chip-view.js';
import type { PastedLinksOptions } from './pasted-links.js';
import { awaitReference, freshReference } from './reference-states.js';
import type { TrackedChanges } from './track-changes.js';
import { undoState } from './y-keys.js';

/** A word pasted alone that may be a link a provider knows (pasted-links.ts). */
export interface PastedWord {
  /** What was pasted, trimmed. */
  text: string;
  /** What the page lent the editor as the paste went in: the providers asked. */
  host: EditorHost;
  /** What the paste went in over: the caret, or the selection it replaced. */
  at: Range;
  /** Every change since, from the paste on. */
  changes: TrackedChanges;
}

/** A link pasted alone whose address a provider knows: what it points at, and what it reads. */
export interface PastedReference {
  kind: ReferenceKind;
  id: string;
  /** What was pasted, trimmed: the link's text. */
  text: string;
  /** Where the link points, as it stores it. */
  href: string;
  provider: ReferenceProvider;
}

/** A link pasted alone whose address a provider knows, on its way to becoming its chip. */
export interface PastedLink extends PastedReference {
  /** What the paste went in over: the caret, or the selection it replaced. */
  at: Range;
  /** Every change since, from the paste on. */
  changes: TrackedChanges;
}

/**
 * What `pasted` points at, if it is one web address alone (spaces around it
 * aside) that the first provider with a resolve and a parseUrl knows: a
 * task's before a note's. Null for anything else: more words, a chip or a
 * picture with it (each reads as U+FFFC, which no address holds), an email
 * address, a parseUrl that throws or answers nothing.
 */
export function pastedReference(pasted: string, host: EditorHost): PastedReference | null {
  const text = pasted.trim();
  const href = /[\s\ufffc]/u.test(text) ? null : linkHref(text);
  if (!href || !/^https?:/iu.test(href)) {
    return null;
  }
  for (const kind of REFERENCE_KINDS) {
    const provider = host.references?.[kind];
    if (typeof provider?.resolve !== 'function' || typeof provider.parseUrl !== 'function') {
      continue;
    }
    let id: unknown = null;
    try {
      id = provider.parseUrl(href);
    } catch {
      // The host's own mistake: as if it knew no such address.
    }
    const key = typeof id === 'string' ? id.trim() : '';
    if (key && key.length <= 128) {
      return { kind, id: key, text, href, provider };
    }
  }

  return null;
}

/** At most this many characters of a chip's label, as editor-core stores it. */
const LABEL_LIMIT = 512;

/** How to stop following the chip a paste made last in each editor: only the latest notice offers Undo. */
const followed = new WeakMap<Editor, () => void>();

/**
 * What `look` finds in `range`, where it finds one thing only, each told
 * apart by where it starts: null where it finds nothing, or two things there
 * could be. A range widened by what was typed at its edges, or made a whole
 * block by a collaborator's change (y-tiptap writes one by replacing all of
 * the block), may hold more than the one looked for.
 */
function onlyIn(
  doc: ProseMirrorNode,
  { from, to }: Range,
  look: (node: ProseMirrorNode, pos: number) => Range | undefined,
): Range | null {
  const found = new Map<number, Range>();
  doc.nodesBetween(from, to, (node, pos) => {
    const each = look(node, pos);
    if (each) {
      found.set(each.from, each);
    }
  });

  return found.size === 1 ? ([...found.values()][0] ?? null) : null;
}

/**
 * The pasted link in `range`, whole and as it went in: text that reads
 * `link.text` alone, all of it pointing at `link.href`. Null where it is not
 * there any more: edited, removed, or no longer a link.
 */
const linkIn = (doc: ProseMirrorNode, range: Range, link: PastedLink): Range | null =>
  onlyIn(doc, range, (node, pos) => {
    const mark = node.marks.find((each) => each.type.name === 'link' && linkHref(each.attrs['href']) === link.href);
    // Each of its pieces (a word of it in bold, say) finds all of it.
    const whole = mark ? getMarkRange(doc.resolve(pos), mark.type, mark.attrs) : undefined;

    return whole && doc.textBetween(whole.from, whole.to) === link.text ? whole : undefined;
  });

/** Where `chip` is in `range`: null where it is gone, or now points elsewhere. */
const chipIn = (doc: ProseMirrorNode, range: Range, chip: ProseMirrorNode): Range | null =>
  onlyIn(doc, range, (node, pos) =>
    node.type === chip.type && node.attrs['kind'] === chip.attrs['kind'] && node.attrs['id'] === chip.attrs['id']
      ? { from: pos, to: pos + node.nodeSize }
      : undefined,
  );

/**
 * Ends the undo step the last change made, so that what is typed next is a
 * step of its own, not that change's: Yjs's undo manager in a live note
 * (y-tiptap wrote the change to it as it went in), else ProseMirror's
 * history, which an empty transaction closing it tells.
 */
function closeUndoStep(editor: Editor): void {
  undoState(editor.state)?.undoManager.stopCapturing();
  editor.view.dispatch(closeHistory(editor.state.tr));
}

/**
 * Says the link became a chip, with Undo, which puts the link back as it was
 * pasted. Not the editor's undo, which after an edit since would take back
 * that edit instead: the chip itself, found where it is now. It is followed
 * through every change from here on, one mapping per change, for as long as
 * its notice may still offer Undo, which a keyboard on its button keeps up
 * however long: until its Undo runs, a newer paste's notice takes its place,
 * or the editor goes. Typing at its edges widens where it is looked for; a
 * live note's change to its block, which y-tiptap writes by replacing all of
 * it, makes that the whole block.
 */
function offerUndo(
  editor: Editor,
  kind: ReferenceKind,
  chip: ProseMirrorNode,
  at: number,
  pasted: Fragment,
  { translate, notify }: PastedLinksOptions,
): void {
  followed.get(editor)?.();
  const range: Range = { from: at, to: at + chip.nodeSize };
  const follow = ({ transaction, appendedTransactions }: EditorEvents['transaction']) => {
    for (const tr of [transaction, ...appendedTransactions]) {
      range.from = tr.mapping.map(range.from, -1);
      range.to = tr.mapping.map(range.to, 1);
    }
  };
  // An editor that goes lets go of every listener itself.
  const stop = () => editor.off('transaction', follow);
  editor.on('transaction', follow);
  followed.set(editor, stop);
  const t = translate();
  notify({
    text:
      kind === 'task'
        ? t('rich-editor.pasted-task', 'Pasted as a task')
        : t('rich-editor.pasted-note', 'Pasted as a note'),
    undo: false,
    action: {
      label: t('rich-editor.undo', 'Undo'),
      // Focus goes back to the editor only from it, or from this button
      // reached with Tab: a tap leaves the keyboard as it was.
      run: ({ refocus }) => {
        stop();
        const now = editor.isEditable ? chipIn(editor.state.doc, range, chip) : null;
        if (!now) {
          notify(null);

          return;
        }
        undoState(editor.state)?.undoManager.stopCapturing();
        (refocus ? editor.chain().focus() : editor.chain())
          .command(({ tr }) => {
            closeHistory(tr).replaceWith(now.from, now.to, pasted);

            return true;
          })
          .run();
        closeUndoStep(editor);
        notify({ text: t('rich-editor.undone', 'Action undone.'), undo: false });
      },
    },
  });
}

/** The link, found again in `range`, made its chip, labelled as resolve says: and Undo offered. */
function swap(editor: Editor, link: PastedLink, range: Range, label: string, options: PastedLinksOptions): void {
  const { state } = editor;
  const found = linkIn(state.doc, range, link);
  const mention = state.schema.nodes['mention'];
  // Only where a chip may go: the link may have moved meanwhile, into a
  // section's title (which takes links, not chips) or code.
  if (!found || !mention || !chipFits(state, found.from, found.to)) {
    return;
  }
  const chip = mention.create({ id: link.id, label: label.slice(0, LABEL_LIMIT), kind: link.kind });
  const pasted = state.doc.slice(found.from, found.to).content;
  // An undo step of its own, after the paste's and before what is typed
  // next: undo takes back the chip alone, and the link is there again. In a
  // live note Yjs's undo manager keeps the steps, else ProseMirror's history.
  undoState(state)?.undoManager.stopCapturing();
  // A chip reads as a space to autolink, which would link a word before it.
  editor.view.dispatch(closeHistory(state.tr.replaceWith(found.from, found.to, chip)).setMeta('preventAutolink', true));
  closeUndoStep(editor);
  offerUndo(editor, link.kind, chip, found.from, pasted, options);
}

/**
 * A word pasted alone that may be a link a provider knows (pasted-links.ts):
 * where its address is one a provider tells the item of (pastedReference),
 * made that item's chip once resolve says the reader may see it, and its
 * title, which the chip stores as its label, as a chip chosen from a search
 * stores the title listed: then a notice says so and offers Undo, which
 * puts the link back. An answer from the last minute is taken at once; an
 * older one is asked for again first, as its title would go into the
 * document. The link is found again where the paste went in, followed
 * through every change since, typed or a collaborator's, as an upload is;
 * one edited or removed meanwhile is left as it is. Nothing changes
 * without an answer (resolve failed, or left the id out), without access
 * or a title, in an editor that no longer takes edits, or where the place
 * became one a chip cannot go. While a word is being composed (an Android
 * keyboard composes each one, Telex and VNI too), the change waits for it
 * to end: the keyboard's place in the text would move under it.
 */
export function chipPastedLink(editor: Editor, pasted: PastedWord, options: PastedLinksOptions): void {
  const { changes } = pasted;
  const reference = editor.isDestroyed ? null : pastedReference(pasted.text, pasted.host);
  if (!reference) {
    changes.stop();

    return;
  }
  const link: PastedLink = { ...reference, at: pasted.at, changes };
  const { provider, kind, id } = link;
  let stopWaiting: () => void = () => undefined;
  const settle = () => {
    stopWaiting();
    changes.stop();
    editor.off('destroy', settle);
  };
  editor.on('destroy', settle);
  const answered = (state: ReferenceState | null) => {
    if (editor.view.composing) {
      stopWaiting = afterComposition(editor, () => answered(state));

      return;
    }
    // The paste, and whatever went in at its edges since.
    const range: Range = { from: changes.moves.map(link.at.from, -1), to: changes.moves.map(link.at.to, 1) };
    settle();
    // A state holds a title only with access (reference-states).
    const label = state?.label;
    if (label && editor.isEditable) {
      swap(editor, link, range, label, options);
    }
  };
  // Null: an answer from the last minute left it out.
  const known = freshReference(provider, kind, id);
  if (known !== undefined) {
    answered(known);
  } else {
    stopWaiting = awaitReference(provider, kind, id, answered);
  }
}

/**
 * Runs `then` once the composition under way has ended and ProseMirror has
 * read its word in (a task later): at its compositionend, or at the first
 * change after it ended otherwise. The function returned stops waiting.
 */
function afterComposition(editor: Editor, then: () => void): () => void {
  const { dom } = editor.view;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ended = () => {
    if (editor.view.composing) {
      return;
    }
    stop();
    timer = setTimeout(then, 0);
  };
  const stop = () => {
    dom.removeEventListener('compositionend', ended);
    editor.off('transaction', ended);
  };
  dom.addEventListener('compositionend', ended);
  editor.on('transaction', ended);

  return () => {
    stop();
    clearTimeout(timer);
  };
}
