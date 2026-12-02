import {
  type ContentMatch,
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

/** The words of a JSON node holding none of its own: a text's, a break's space, a mention's name. */
function ownText(json: Json): string | null {
  if (typeof json['text'] === 'string') return json['text'];
  if (json['type'] === 'hardBreak') return ' ';
  if (json['type'] === 'mention') {
    const label = isRecord(json['attrs']) ? json['attrs']['label'] : null;
    return typeof label === 'string' && label ? `@${label}` : '';
  }
  return null;
}

/**
 * Plain text of a JSON subtree. Runs of text join as they are (a word split
 * by marks, `**Hel**lo`, stays one word); blocks are separated by a space,
 * and so is a hard break. A node's own words (a text's, a mention's name)
 * come first, then those of anything it holds, even where it may hold
 * nothing.
 */
function textOf(json: unknown): string {
  if (!isRecord(json)) return '';

  let text = ownText(json) ?? '';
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

/** Media, a divider, a table of contents: a block that holds nothing, whose words cannot stand for it. */
const isBlockAtom = (node: ProseMirrorNode): boolean => node.isBlock && node.isAtom;

/** The block atoms in `node`, itself included: what reducing it to words would lose. */
function blockAtomsIn(node: ProseMirrorNode): ProseMirrorNode[] {
  if (isBlockAtom(node)) return [node];
  const atoms: ProseMirrorNode[] = [];
  node.descendants((child) => {
    if (isBlockAtom(child)) atoms.push(child);
    return !child.isAtom;
  });
  return atoms;
}

/**
 * What fitting a node's children leaves: the content it holds, in an order
 * its schema accepts, and what had no place in it, for its parent to place.
 */
interface Fitted {
  content: ProseMirrorNode[];
  hoisted: ProseMirrorNode[];
}

/**
 * A node as its parent is given it: repaired, or hoisted out of the node
 * before it, which had no place for it (fitBlocks places those last).
 */
interface Part {
  node: ProseMirrorNode;
  hoisted: boolean;
}

const partsOf = (nodes: readonly ProseMirrorNode[], hoisted = false): Part[] =>
  nodes.map((node) => ({ node, hoisted }));

/**
 * Inline content as `type` may hold it: block children reduced to their
 * words (their media, a divider, kept: hoisted to the parent), inline nodes
 * it refuses (a mention in a plain-text title) to theirs, marks it refuses
 * removed.
 */
function fitInline(type: NodeType, children: readonly ProseMirrorNode[], schema: Schema): Fitted {
  const hoisted: ProseMirrorNode[] = [];
  const content = children
    .flatMap((child) => {
      if (child.isText || (child.isInline && type.contentMatch.matchType(child.type))) {
        return [child];
      }
      if (!child.isInline) hoisted.push(...blockAtomsIn(child));
      const text = child.isInline ? inlineText(child) : blockText(child);
      return text ? [schema.text(text, child.marks)] : [];
    })
    .map((child) => child.mark(child.marks.filter((mark) => type.allowsMarkType(mark.type))));

  return { content, hoisted };
}

/** `child` in a wrapper `match` takes next: a list item in a list, a row in a table, a tab with its title. */
function wrapFor(match: ContentMatch, child: ProseMirrorNode): ProseMirrorNode | null {
  const wrapping = match.findWrapping(child.type);
  if (wrapping && wrapping.length > 0) {
    let wrapped: ProseMirrorNode | null = child;
    for (let index = wrapping.length - 1; index >= 0 && wrapped; index--) {
      wrapped = (wrapping[index] as NodeType).createAndFill(null, wrapped);
    }
    if (wrapped) return wrapped;
  }
  // A wrapper that needs more before the child (a tab its title first).
  for (let index = 0; index < match.edgeCount; index++) {
    const wrapped = match.edge(index).type.createAndFill(null, child);
    if (wrapped) return wrapped;
  }
  return null;
}

/**
 * Blocks as a container of `type` holds them, fitted in its content's order,
 * each child where the schema has reached:
 * 1. where it goes as it is;
 * 2. after what must come before it, filled in (a tab's missing title);
 * 3. a title, or a heading where only paragraphs go: its words, as a paragraph;
 * 4. in a wrapper this place takes (a list item in a list, a row in a table);
 * 5. a container gives up its blocks, each placed in turn;
 * 6. anything else, an atom above all, has no place here: hoisted, for the
 *    parent to place after this node.
 * What a child hoisted goes right after it only where it fits as it is.
 * Anything more (a wrapper, a fill) could take the place of what follows
 * (an image from a summary, the details' body), so it waits until the
 * children after it are placed. Runs of inline nodes come as a paragraph;
 * what must close the content (a step's missing body) is filled in last.
 */
function fitBlocks(type: NodeType, children: readonly Part[], schema: Schema): Fitted {
  const paragraph = schema.nodes['paragraph'] as NodeType;
  const content: ProseMirrorNode[] = [];
  const hoisted: ProseMirrorNode[] = [];
  let match = type.contentMatch;
  const accept = (node: ProseMirrorNode) => {
    content.push(node);
    match = match.matchType(node.type) as ContentMatch;
  };

  const place = (child: ProseMirrorNode): void => {
    if (match.matchType(child.type)) return accept(child);

    const fill = match.fillBefore(Fragment.from(child));
    if (fill) {
      fill.forEach(accept);
      return accept(child);
    }

    if (child.isTextblock && child.type !== paragraph) {
      if (child.content.size === 0) return;
      const words = fitInline(paragraph, child.children, schema);
      hoisted.push(...words.hoisted);
      return place(paragraph.create(null, words.content));
    }

    const wrapped = wrapFor(match, child);
    if (wrapped && match.matchType(wrapped.type)) return accept(wrapped);

    if (!child.isLeaf && !child.isTextblock) return child.forEach(place);
    hoisted.push(child);
  };

  let run: ProseMirrorNode[] = [];
  const flush = () => {
    if (run.length > 0) place(paragraph.create(null, fitInline(paragraph, run, schema).content));
    run = [];
  };
  const waiting: ProseMirrorNode[] = [];
  for (const { node: child, hoisted: fromBefore } of children) {
    if (child.isInline) run.push(child);
    else {
      flush();
      if (!fromBefore) place(child);
      else if (match.matchType(child.type)) accept(child);
      else waiting.push(child);
    }
  }
  flush();
  waiting.forEach(place);

  closing(match, paragraph)?.forEach(accept);
  return { content, hoisted };
}

/**
 * What must close content `match` has reached: an empty paragraph where one
 * may, else the schema's own fill. Never an empty picture, which the schema
 * would choose for a carousel, its slides' first type.
 */
function closing(match: ContentMatch, paragraph: NodeType): Fragment | null {
  if (match.validEnd) return Fragment.empty;
  if (match.matchType(paragraph)?.validEnd) return Fragment.from(paragraph.create());
  return match.fillBefore(Fragment.empty, true);
}

/** Fit converted children to `type`: a textblock's inline content, a container's blocks (fitInline, fitBlocks). */
function fitChildren(type: NodeType, children: readonly Part[], schema: Schema): Fitted {
  const nodes = children.map(({ node }) => node);
  return type.inlineContent ? fitInline(type, nodes, schema) : fitBlocks(type, children, schema);
}

/**
 * A node this schema does not know (a newer schema's, or junk) keeps what is
 * inside it: its blocks, unwrapped, with their structure and media; inline
 * content becomes a paragraph, marks and mentions included. Only a node with
 * nothing to unwrap falls back to its text.
 */
function unwrap(json: Json, schema: Schema): Part[] {
  const children = asArray(json['content']).flatMap((child) => repair(child, schema));
  if (children.length === 0) return partsOf(paragraphOf(textOf(json), schema));
  if (children.some(({ node }) => !node.isInline)) return children;

  const paragraph = schema.nodes['paragraph'] as NodeType;
  const inline = children.map(({ node }) => node);
  return partsOf([paragraph.create(null, fitInline(paragraph, inline, schema).content)]);
}

/**
 * A JSON node as the parts that stand for it: itself if it can be built,
 * then what had no place in it (fitChildren), hoisted, and the words of
 * content a node that holds none was given.
 */
function repair(json: unknown, schema: Schema): Part[] {
  if (!isRecord(json)) return [];

  if (json['type'] === 'text') {
    const text = typeof json['text'] === 'string' ? json['text'] : '';
    return partsOf(text ? [schema.text(text, marksFrom(json['marks'], schema))] : []);
  }

  const type = typeof json['type'] === 'string' ? schema.nodes[json['type']] : undefined;
  if (!type || type === schema.topNodeType) return unwrap(json, schema);

  const attrs = isRecord(json['attrs']) ? json['attrs'] : null;
  const repaired = asArray(json['content']).flatMap((child) => repair(child, schema));
  // A node that holds nothing keeps the words of what it was given (below),
  // and its media, a divider: hoisted after it.
  const { content: children, hoisted } = type.isLeaf
    ? { content: [], hoisted: repaired.flatMap(({ node }) => blockAtomsIn(node)) }
    : fitChildren(type, repaired, schema);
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
        return [...partsOf([built]), ...partsOf(hoisted, true), ...partsOf(after)];
      }
    } catch {
      // try the next, more forgiving build
    }
  }

  // Structure could not be kept: keep the words, and what was hoisted.
  const text = textOf(json);
  const kept = text ? (type.isInline ? [schema.text(text)] : paragraphOf(text, schema)) : [];
  return [...partsOf(kept), ...partsOf(hoisted, true)];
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
    const fitted = fitChildren(
      top,
      isRecord(json) ? asArray(json['content']).flatMap((child) => repair(child, schema)) : [],
      schema,
    );
    // The document takes every block; anything still without a place keeps its words.
    const blocks = [
      ...fitted.content,
      ...fitted.hoisted.flatMap((node) => paragraphOf(blockText(node), schema)),
    ];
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
