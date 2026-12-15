import { attributeSchema, introducedIn, lowerDoc } from '@codertapsu/editor-core';
import { Extension } from '@tiptap/core';
import { isHistoryTransaction } from '@tiptap/pm/history';
import { Fragment, type Node as ProseMirrorNode, type Schema, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';
import { AttrStep, ReplaceAroundStep, ReplaceStep } from '@tiptap/pm/transform';

import { isSyncChange } from './y-keys.js';

/**
 * The schema ceiling: while the host's ceiling is 1, this editor writes no
 * schema-2 content of any kind. That covers the blocks (carousel,
 * tabs, steps, table of contents) and the attributes 0.3.0 added: media
 * alignment, image radius, video playback, table borders and density, cell
 * colours and alignment, divider styles. Readers that know only schema 1
 * cannot read them, and in a shared note their editor would drop them for
 * everyone.
 *
 * What may be written is `allowed`, read on every paste and change: the
 * host's ceiling, 1 or 2, and in a note never below the room's own stamp.
 * Pasted content above it is lowered (lowerSlice). Any other local change
 * that would write it is refused. Not checked: what the room syncs in (its
 * writer was allowed to write it), what is loaded from storage (SCHEMA_LOAD),
 * which is shown as stored, and undo and redo, which only bring back what
 * the editor held. Refusing one would jam the history: it offers the same
 * step again on every press. Every non-shared save lowers to the ceiling
 * anyway (writeEditorValue, and a new note's envelope); a shared note's undo
 * is Yjs's, and arrives as a sync.
 *
 * A refused change fails quietly: commands still report success, and
 * editor.can() never runs filters. So a control that offers schema-2
 * content (stack B's blocks, their settings) must read the ceiling itself
 * and not offer what it would refuse.
 */

/** Meta on a transaction that loads stored content: it is not written here, so the ceiling lets it through. */
export const SCHEMA_LOAD = 'zraSchemaLoad';

/** The schema a node needs for itself: its type, and each attribute's value (its content aside). */
function nodeNeed(node: ProseMirrorNode): number {
  let need = introducedIn(node.type.name);
  for (const [attr, value] of Object.entries(node.attrs)) {
    need = Math.max(need, attributeSchema(node.type.name, attr, value));
  }

  return need;
}

/** The newest schema anything in a fragment needs, at any depth. */
export function fragmentNeed(fragment: Fragment): number {
  let need = 1;
  fragment.descendants((node) => {
    need = Math.max(need, nodeNeed(node));
  });

  return need;
}

function hasNewerNode(fragment: Fragment, allowed: number): boolean {
  let newer = false;
  fragment.descendants((node) => {
    newer ||= introducedIn(node.type.name) > allowed;

    return !newer;
  });

  return newer;
}

/** The fragment with every attribute newer than `allowed` back at its default, at any depth. */
function withoutNewerAttrs(fragment: Fragment, allowed: number): Fragment {
  const nodes: ProseMirrorNode[] = [];
  fragment.forEach((node) => {
    if (node.isText) {
      nodes.push(node);

      return;
    }
    const attrs: Record<string, unknown> = { ...node.attrs };
    for (const attr of Object.keys(attrs)) {
      if (introducedIn(node.type.name, attr) > allowed) {
        attrs[attr] = (node.type.spec.attrs?.[attr] as { default?: unknown } | undefined)?.default ?? null;
      }
    }
    nodes.push(node.type.create(attrs, withoutNewerAttrs(node.content, allowed), node.marks));
  });

  return Fragment.fromArray(nodes);
}

/**
 * A pasted slice at no more than `allowed`. Newer attributes go back to their
 * default where they are, so the slice keeps its shape: a table pasted from
 * a spreadsheet with coloured cells is still a table, open as it was pasted.
 * Newer nodes take their older form (lowerDoc: a carousel's slides one
 * after another, a tab's title in bold over its panel, steps as a numbered
 * list), and the slice then opens as far as it can.
 */
export function lowerSlice(slice: Slice, allowed: number, schema: Schema): Slice {
  if (fragmentNeed(slice.content) <= allowed) {
    return slice;
  }
  if (!hasNewerNode(slice.content, allowed)) {
    return new Slice(withoutNewerAttrs(slice.content, allowed), slice.openStart, slice.openEnd);
  }
  const lowered = lowerDoc({ type: 'doc', content: slice.content.toJSON() ?? [] }, allowed);

  return Slice.maxOpen(Fragment.fromJSON(schema, lowered.content ?? []));
}

/**
 * Whether a change writes nothing newer than `allowed`, or than what it
 * replaces. Each step is judged on what it writes: a replace's slice (at
 * any depth, wrappers included) or an attribute's value. That is held
 * against the larger of `allowed` and the schema of what the step takes out:
 * for a replace, the range it removes; for a replace around a gap, the
 * wrapper it swaps (the gap's content stays); for an attribute, its old
 * value.
 *
 * So the editor goes on working on content above the ceiling that it already
 * holds: a note in the moment before its raise arrives, or a composer whose
 * switch went off while it was open. Aligning a colored cell keeps its color,
 * merging cells keeps theirs, an aligned image can be resized, and Backspace
 * joins across steps. Typing inside such content was always fine. What it
 * does not do is bring schema 2 in where there was none.
 */
export function withinCeiling(tr: Transaction, allowed: number): boolean {
  return tr.steps.every((step, index) => {
    const before = tr.docs[index];
    if (!before) {
      return true;
    }
    if (step instanceof ReplaceStep) {
      const removed = fragmentNeed(before.slice(step.from, step.to).content);

      return fragmentNeed(step.slice.content) <= Math.max(allowed, removed);
    }
    if (step instanceof ReplaceAroundStep) {
      const wrapper = Math.max(
        fragmentNeed(before.slice(step.from, step.gapFrom).content),
        fragmentNeed(before.slice(step.gapTo, step.to).content),
      );

      return fragmentNeed(step.slice.content) <= Math.max(allowed, wrapper);
    }
    if (step instanceof AttrStep) {
      const node = before.nodeAt(step.pos);
      if (!node) {
        return true;
      }
      const type = node.type.name;

      return (
        attributeSchema(type, step.attr, step.value) <=
        Math.max(allowed, attributeSchema(type, step.attr, node.attrs[step.attr]))
      );
    }

    // Marks are all schema 1; a document attribute is not content.
    return true;
  });
}

export interface SchemaCeilingOptions {
  /** The newest schema this editor may write now: read on every paste and every change. */
  allowed: () => number;
}

export const SchemaCeiling = Extension.create<SchemaCeilingOptions>({
  name: 'zraSchemaCeiling',

  addOptions() {
    return { allowed: () => 1 };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    const { schema } = this.editor;

    return [
      new Plugin({
        key: new PluginKey('zraSchemaCeiling'),
        props: {
          // Paste and drop both come through here.
          transformPasted: (slice) => lowerSlice(slice, options.allowed(), schema),
        },
        filterTransaction: (tr) =>
          !tr.docChanged ||
          isSyncChange(tr) ||
          isHistoryTransaction(tr) ||
          tr.getMeta(SCHEMA_LOAD) === true ||
          withinCeiling(tr, options.allowed()),
      }),
    ];
  },
});
