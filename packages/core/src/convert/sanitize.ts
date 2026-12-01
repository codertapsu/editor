import {
  Fragment,
  Mark,
  Node as ProseMirrorNode,
  type NodeType,
  type Schema,
} from '@tiptap/pm/model';

import { getEditorSchema } from '../schema/extensions.js';

/**
 * Every document handed to an editor, a renderer or the Yjs binding passes
 * through here. Content the schema rejects must never reach the binding: it
 * DELETES shared content it cannot build, for every collaborator.
 */

export interface ValidDoc {
  doc: ProseMirrorNode;
  /** True when the input did not pass the schema as-is and was rebuilt. */
  repaired: boolean;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

const INLINE_TYPES = new Set(['text', 'mention', 'hardBreak']);

function isInlineJson(json: unknown): boolean {
  return (
    isRecord(json) && (typeof json['text'] === 'string' || INLINE_TYPES.has(String(json['type'])))
  );
}

/**
 * Plain text of a JSON subtree. Runs of text join as they are (a word split
 * by marks, `**Hel**lo`, stays one word); blocks are separated by a space,
 * and so is a hard break.
 */
function textOf(json: unknown): string {
  if (!isRecord(json)) return '';
  if (typeof json['text'] === 'string') return json['text'];
  if (json['type'] === 'hardBreak') return ' ';
  if (json['type'] === 'mention' && isRecord(json['attrs'])) {
    const label = json['attrs']['label'];
    return typeof label === 'string' && label ? `@${label}` : '';
  }

  let text = '';
  let afterBlock = false;
  for (const child of asArray(json['content'])) {
    const part = textOf(child);
    if (!part) continue;
    const inline = isInlineJson(child);
    text += text && (afterBlock || !inline) ? ` ${part}` : part;
    afterBlock = !inline;
  }
  return text;
}

function marksFrom(json: unknown, schema: Schema): readonly Mark[] {
  let marks: readonly Mark[] = Mark.none;
  for (const markJson of asArray(json)) {
    if (
      !isRecord(markJson) ||
      typeof markJson['type'] !== 'string' ||
      !schema.marks[markJson['type']]
    )
      continue;
    try {
      // addToSet keeps the set valid: a mark that excludes others replaces them.
      marks = schema.markFromJSON(markJson).addToSet(marks);
    } catch {
      // A mark whose attributes do not validate is dropped; its text stays.
    }
  }
  return marks;
}

function paragraphOf(text: string, schema: Schema): ProseMirrorNode[] {
  return text ? [schema.node('paragraph', null, schema.text(text))] : [];
}

/** Titles (a tab's, a step's): text that, out of place, reads as a paragraph. */
const TITLES = new Set(['tabTitle', 'stepTitle', 'detailsSummary']);

const holdable = new WeakMap<NodeType, ReadonlySet<NodeType>>();

/** Every node type `container` may hold, wherever in its content. */
function typesHeldBy(container: NodeType): ReadonlySet<NodeType> {
  let types = holdable.get(container);
  if (!types) {
    const found = new Set<NodeType>();
    const seen = new Set([container.contentMatch]);
    const pending = [container.contentMatch];
    for (let match = pending.pop(); match; match = pending.pop()) {
      for (let index = 0; index < match.edgeCount; index++) {
        const { type, next } = match.edge(index);
        found.add(type);
        if (!seen.has(next)) {
          seen.add(next);
          pending.push(next);
        }
      }
    }
    types = found;
    holdable.set(container, types);
  }
  return types;
}

/** The words of an inline node `type` may not hold: a mention's name, a break's space. */
function inlineText(node: ProseMirrorNode): string {
  if (node.type.name === 'mention') {
    const label = node.attrs['label'];
    return typeof label === 'string' && label ? `@${label}` : '';
  }
  return node.type.name === 'hardBreak' ? ' ' : node.textContent;
}

/** A block's words, blocks apart by a space: what is left of it in a textblock. */
const blockText = (node: ProseMirrorNode): string =>
  node.textBetween(0, node.content.size, ' ', inlineText);

/**
 * Inline content as `type` may hold it: block children reduced to their
 * words, inline nodes it refuses (a mention in a plain-text title) to theirs,
 * marks it refuses removed.
 */
function fitInline(
  type: NodeType,
  children: readonly ProseMirrorNode[],
  schema: Schema,
): ProseMirrorNode[] {
  return children
    .flatMap((child) => {
      if (child.isText || (child.isInline && type.contentMatch.matchType(child.type))) {
        return [child];
      }
      const text = child.isInline ? inlineText(child) : blockText(child);
      return text ? [schema.text(text, child.marks)] : [];
    })
    .map((child) => child.mark(child.marks.filter((mark) => type.allowsMarkType(mark.type))));
}

/**
 * A block where `container` may hold it. A title out of place becomes a
 * paragraph; a node that fits in a wrapper the container holds (a list item
 * in a list, a tab in tabs, a row in a table) is wrapped; anything else gives
 * up its content, fitted the same way. Only an atom with no place goes.
 */
function placeIn(container: NodeType, child: ProseMirrorNode, schema: Schema): ProseMirrorNode[] {
  const held = typesHeldBy(container);
  if (held.has(child.type)) return [child];

  const paragraph = schema.nodes['paragraph'] as NodeType;
  if (TITLES.has(child.type.name) || (child.isTextblock && child.type !== paragraph)) {
    return child.content.size > 0
      ? placeIn(
          container,
          paragraph.create(null, fitInline(paragraph, child.children, schema)),
          schema,
        )
      : [];
  }

  const wrapping = container.contentMatch.findWrapping(child.type);
  if (wrapping && wrapping.length > 0) {
    let wrapped: ProseMirrorNode | null = child;
    for (let index = wrapping.length - 1; index >= 0 && wrapped; index--) {
      wrapped = (wrapping[index] as NodeType).createAndFill(null, wrapped);
    }
    if (wrapped) return [wrapped];
  }
  // A wrapper that needs more before it (a tab needs its title first).
  for (const wrapper of held) {
    const wrapped = wrapper.createAndFill(null, child);
    if (wrapped) return [wrapped];
  }

  // Anything else gives up its content, each block placed in turn.
  if (child.isTextblock || child.isLeaf) return [];
  return child.children.flatMap((grandchild) => placeIn(container, grandchild, schema));
}

/**
 * Fit converted children to `type`: a textblock takes only inline nodes (block
 * children are reduced to their text), a container takes only the blocks it
 * may hold (runs of inline nodes are wrapped in a paragraph, other blocks
 * placed as placeIn says), and marks the type does not allow are removed.
 */
function fitChildren(
  type: NodeType,
  children: ProseMirrorNode[],
  schema: Schema,
): ProseMirrorNode[] {
  if (type.inlineContent) return fitInline(type, children, schema);

  const fitted: ProseMirrorNode[] = [];
  let run: ProseMirrorNode[] = [];
  const flush = () => {
    if (run.length > 0) fitted.push(...placeIn(type, schema.node('paragraph', null, run), schema));
    run = [];
  };
  for (const child of children) {
    if (child.isInline) run.push(child);
    else {
      flush();
      fitted.push(...placeIn(type, child, schema));
    }
  }
  flush();
  return fitted;
}

/**
 * A node this schema does not know (a newer schema's, or junk) keeps what is
 * inside it: its blocks, unwrapped, with their structure and media; inline
 * content becomes a paragraph, marks and mentions included. Only a node with
 * nothing to unwrap falls back to its text.
 */
function unwrap(json: Json, schema: Schema): ProseMirrorNode[] {
  const children = asArray(json['content']).flatMap((child) => repair(child, schema));
  if (children.length === 0) return paragraphOf(textOf(json), schema);
  if (children.some((child) => !child.isInline)) return children;

  const paragraph = schema.nodes['paragraph'] as NodeType;
  return [paragraph.create(null, fitChildren(paragraph, children, schema))];
}

function repair(json: unknown, schema: Schema): ProseMirrorNode[] {
  if (!isRecord(json)) return [];

  if (json['type'] === 'text') {
    const text = typeof json['text'] === 'string' ? json['text'] : '';
    return text ? [schema.text(text, marksFrom(json['marks'], schema))] : [];
  }

  const type = typeof json['type'] === 'string' ? schema.nodes[json['type']] : undefined;
  if (!type || type === schema.topNodeType) return unwrap(json, schema);

  const attrs = isRecord(json['attrs']) ? json['attrs'] : null;
  const children = fitChildren(
    type,
    asArray(json['content']).flatMap((child) => repair(child, schema)),
    schema,
  );
  const marks = marksFrom(json['marks'], schema);
  // Content given to a node that holds none (a caption a newer schema put in
  // an image) is not lost: its words follow the node.
  const words = type.isLeaf ? textOf({ content: json['content'] }) : '';
  const after = words ? (type.isInline ? [schema.text(words)] : paragraphOf(words, schema)) : [];

  for (const build of [
    () => type.createChecked(attrs, children, marks),
    () => type.createAndFill(attrs, children, marks),
  ]) {
    try {
      const built = build();
      if (built) {
        built.check();
        return [built, ...after];
      }
    } catch {
      // try the next, more forgiving build
    }
  }

  // Structure could not be kept: keep the words.
  const text = textOf(json);
  if (!text) return [];
  return type.isInline ? [schema.text(text)] : paragraphOf(text, schema);
}

export function toValidDoc(json: unknown, schema: Schema = getEditorSchema()): ValidDoc {
  try {
    const doc = schema.nodeFromJSON(json);
    // A lone valid node (`{ type: 'paragraph' }`) parses fine but is not a document.
    if (doc.type !== schema.topNodeType) throw new RangeError('not a document');
    doc.check();
    return { doc, repaired: false };
  } catch {
    const top = schema.topNodeType;
    const blocks = fitChildren(
      top,
      isRecord(json) ? asArray(json['content']).flatMap((child) => repair(child, schema)) : [],
      schema,
    );
    // Never an empty document for want of one block: failing as a whole, it
    // keeps each block it can, and the words of the rest.
    const doc =
      top.createAndFill(null, blocks) ??
      top.createAndFill(
        null,
        blocks.flatMap((block) =>
          top.validContent(Fragment.from(block)) ? [block] : paragraphOf(block.textContent, schema),
        ),
      ) ??
      (top.createAndFill() as ProseMirrorNode);
    return { doc, repaired: true };
  }
}
