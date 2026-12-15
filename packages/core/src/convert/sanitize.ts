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
  return isRecord(json) && (typeof json['text'] === 'string' || INLINE_TYPES.has(String(json['type'])));
}

/** The words of a JSON node holding none of its own: a text's, a break's space, a mention's name. */
function ownText(json: Json): string | null {
  if (typeof json['text'] === 'string') {
    return json['text'];
  }
  if (json['type'] === 'hardBreak') {
    return ' ';
  }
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
 * nothing. Walked without recursion: a subtree nested past the stack (see
 * MAX_NESTING) still gives up its words.
 */
function textOf(json: unknown): string {
  if (!isRecord(json)) {
    return '';
  }

  interface Frame {
    children: unknown[];
    index: number;
    text: string;
    afterBlock: boolean;
  }
  const frameOf = (node: Json): Frame => ({
    children: asArray(node['content']),
    index: 0,
    text: ownText(node) ?? '',
    afterBlock: false,
  });
  // A child's words, joined to its parent's as the parent's own runs join.
  const join = (frame: Frame, part: string, inline: boolean) => {
    if (!part) {
      return;
    }
    frame.text += frame.text && (frame.afterBlock || !inline) ? ` ${part}` : part;
    frame.afterBlock = !inline;
  };

  const stack: Frame[] = [frameOf(json)];
  for (;;) {
    const frame = stack[stack.length - 1] as Frame;
    if (frame.index < frame.children.length) {
      const child = frame.children[frame.index++];
      if (isRecord(child)) {
        stack.push(frameOf(child));
      }
      continue;
    }
    stack.pop();
    const parent = stack[stack.length - 1];
    if (!parent) {
      return frame.text;
    }
    // The finished frame was the child the parent last stepped past.
    join(parent, frame.text, isInlineJson(parent.children[parent.index - 1]));
  }
}

/**
 * How deeply a document may nest its nodes: deeper, it is never valid as it
 * is, and its repair keeps what lies deeper as words. Far past any document
 * the editors write (lists eight deep in tabs in a table come to about 25),
 * well within the stack of every step that walks a document: parsing,
 * checking, rendering, this repair.
 */
export const MAX_NESTING = 128;

/**
 * How deep a repair keeps nodes as they are when it has to rebuild what it
 * built, which nested past MAX_NESTING. A node deeper becomes a paragraph of
 * its words, which may need a row and a cell to stand where it was (in a
 * table): that paragraph and its text still fit within MAX_NESTING.
 */
const KEPT_NESTING = MAX_NESTING - 4;

/** Whether `json` nests nodes deeper than `limit` levels of `content`, found without recursion. */
function nestsDeeperThan(json: unknown, limit: number): boolean {
  const pending: [unknown, number][] = [[json, 0]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [node, depth] = next;
    if (depth > limit) {
      return true;
    }
    if (isRecord(node)) {
      for (const child of asArray(node['content'])) {
        pending.push([child, depth + 1]);
      }
    }
  }
  return false;
}

function marksFrom(json: unknown, schema: Schema): readonly Mark[] {
  let marks: readonly Mark[] = Mark.none;
  for (const markJson of asArray(json)) {
    if (!isRecord(markJson) || typeof markJson['type'] !== 'string' || !schema.marks[markJson['type']]) {
      continue;
    }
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
const blockText = (node: ProseMirrorNode): string => node.textBetween(0, node.content.size, ' ', inlineText);

/** Media, a divider, a table of contents: a block that holds nothing, whose words cannot stand for it. */
const isBlockAtom = (node: ProseMirrorNode): boolean => node.isBlock && node.isAtom;

/** The block atoms in `node`, itself included: what reducing it to words would lose. */
function blockAtomsIn(node: ProseMirrorNode): ProseMirrorNode[] {
  if (isBlockAtom(node)) {
    return [node];
  }
  const atoms: ProseMirrorNode[] = [];
  node.descendants((child) => {
    if (isBlockAtom(child)) {
      atoms.push(child);
    }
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
 * removed. A block's words stand a space apart from what comes before and
 * after them, as textOf joins blocks, unless a space is there already; runs
 * of inline content join as they are.
 */
function fitInline(type: NodeType, children: readonly ProseMirrorNode[], schema: Schema): Fitted {
  const hoisted: ProseMirrorNode[] = [];
  const content: ProseMirrorNode[] = [];
  const textIn = (node: ProseMirrorNode | undefined) => (node?.isText ? (node.text ?? '') : '');
  let afterBlock = false;
  for (const child of children) {
    let node: ProseMirrorNode | null = child;
    if (!(child.isText || (child.isInline && type.contentMatch.matchType(child.type)))) {
      if (!child.isInline) {
        hoisted.push(...blockAtomsIn(child));
      }
      const text = child.isInline ? inlineText(child) : blockText(child);
      node = text ? schema.text(text, child.marks) : null;
    }
    if (!node) {
      continue;
    }
    const last = content[content.length - 1];
    if (last && (afterBlock || !child.isInline) && !/\s$/.test(textIn(last)) && !/^\s/.test(textIn(node))) {
      content.push(schema.text(' '));
    }
    content.push(node.mark(node.marks.filter((mark) => type.allowsMarkType(mark.type))));
    afterBlock = !child.isInline;
  }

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
    if (wrapped) {
      return wrapped;
    }
  }
  // A wrapper that needs more before the child (a tab its title first).
  for (let index = 0; index < match.edgeCount; index++) {
    const wrapped = match.edge(index).type.createAndFill(null, child);
    if (wrapped) {
      return wrapped;
    }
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
    if (match.matchType(child.type)) {
      return accept(child);
    }

    const fill = match.fillBefore(Fragment.from(child));
    if (fill) {
      fill.forEach(accept);
      return accept(child);
    }

    if (child.isTextblock && child.type !== paragraph) {
      if (child.content.size === 0) {
        return;
      }
      const words = fitInline(paragraph, child.children, schema);
      hoisted.push(...words.hoisted);
      return place(paragraph.create(null, words.content));
    }

    const wrapped = wrapFor(match, child);
    if (wrapped && match.matchType(wrapped.type)) {
      return accept(wrapped);
    }

    if (!child.isLeaf && !child.isTextblock) {
      return child.forEach(place);
    }
    hoisted.push(child);
  };

  let run: ProseMirrorNode[] = [];
  const flush = () => {
    if (run.length > 0) {
      place(paragraph.create(null, fitInline(paragraph, run, schema).content));
    }
    run = [];
  };
  const waiting: ProseMirrorNode[] = [];
  for (const { node: child, hoisted: fromBefore } of children) {
    if (child.isInline) {
      run.push(child);
    } else {
      flush();
      if (!fromBefore) {
        place(child);
      } else if (match.matchType(child.type)) {
        accept(child);
      } else {
        waiting.push(child);
      }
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
  if (match.validEnd) {
    return Fragment.empty;
  }
  if (match.matchType(paragraph)?.validEnd) {
    return Fragment.from(paragraph.create());
  }
  return match.fillBefore(Fragment.empty, true);
}

/** Fit converted children to `type`: a textblock's inline content, a container's blocks (fitInline, fitBlocks). */
function fitChildren(type: NodeType, children: readonly Part[], schema: Schema): Fitted {
  const nodes = children.map(({ node }) => node);
  return type.inlineContent ? fitInline(type, nodes, schema) : fitBlocks(type, children, schema);
}

/**
 * A node this schema does not know (a newer schema's, or junk) keeps what is
 * inside it: its blocks, unwrapped, with their structure and media; each run
 * of inline content becomes a paragraph, marks and mentions included, so it
 * never joins the words beside the node. Only a node with nothing to unwrap
 * falls back to its text.
 */
function unwrap(json: Json, schema: Schema, depth: number, keep: number): Part[] {
  const children = asArray(json['content']).flatMap((child) => repair(child, schema, depth + 1, keep));
  if (children.length === 0) {
    return partsOf(paragraphOf(textOf(json), schema));
  }

  const paragraph = schema.nodes['paragraph'] as NodeType;
  const parts: Part[] = [];
  let run: ProseMirrorNode[] = [];
  const flush = () => {
    if (run.length > 0) {
      parts.push(...partsOf([paragraph.create(null, fitInline(paragraph, run, schema).content)]));
    }
    run = [];
  };
  for (const part of children) {
    if (part.node.isInline) {
      run.push(part.node);
    } else {
      flush();
      parts.push(part);
    }
  }
  flush();
  return parts;
}

/**
 * A JSON node as the parts that stand for it: itself if it can be built,
 * then what had no place in it (fitChildren), hoisted, and the words of
 * content a node that holds none was given. Deeper than `keep`, its words only.
 */
function repair(json: unknown, schema: Schema, depth: number, keep: number): Part[] {
  if (!isRecord(json)) {
    return [];
  }
  if (depth > keep) {
    const text = textOf(json);
    if (!isInlineJson(json)) {
      return partsOf(paragraphOf(text, schema));
    }
    return partsOf(text ? [schema.text(text)] : []);
  }

  if (json['type'] === 'text') {
    const text = typeof json['text'] === 'string' ? json['text'] : '';
    return partsOf(text ? [schema.text(text, marksFrom(json['marks'], schema))] : []);
  }

  const type = typeof json['type'] === 'string' ? schema.nodes[json['type']] : undefined;
  if (!type || type === schema.topNodeType) {
    return unwrap(json, schema, depth, keep);
  }

  const attrs = isRecord(json['attrs']) ? json['attrs'] : null;
  const repaired = asArray(json['content']).flatMap((child) => repair(child, schema, depth + 1, keep));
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

/** `json` rebuilt as a document of its blocks, each repaired, nodes deeper than `keep` as their words. */
function rebuild(json: unknown, schema: Schema, keep: number): ProseMirrorNode {
  const top = schema.topNodeType;
  const fitted = fitChildren(
    top,
    isRecord(json) ? asArray(json['content']).flatMap((child) => repair(child, schema, 1, keep)) : [],
    schema,
  );
  // The document takes every block; anything still without a place keeps its words.
  const blocks = [...fitted.content, ...fitted.hoisted.flatMap((node) => paragraphOf(blockText(node), schema))];
  // Never an empty document for want of one block: failing as a whole, it
  // keeps each block it can, and the words of the rest.
  return (
    top.createAndFill(null, blocks) ??
    top.createAndFill(
      null,
      blocks.flatMap((block) =>
        top.validContent(Fragment.from(block)) ? [block] : paragraphOf(block.textContent, schema),
      ),
    ) ??
    (top.createAndFill() as ProseMirrorNode)
  );
}

export function toValidDoc(json: unknown, schema: Schema = getEditorSchema()): ValidDoc {
  // Nested past MAX_NESTING, it is never valid as it is: what lies deeper
  // keeps its words, and the parser never meets a stack it cannot take.
  const tooDeep = nestsDeeperThan(json, MAX_NESTING);
  try {
    if (tooDeep) {
      throw new RangeError('nested too deeply');
    }
    const doc = schema.nodeFromJSON(json);
    // A lone valid node (`{ type: 'paragraph' }`) parses fine but is not a document.
    if (doc.type !== schema.topNodeType) {
      throw new RangeError('not a document');
    }
    doc.check();
    return { doc, repaired: false };
  } catch {
    // Everything within MAX_NESTING kept as it is, what lies deeper as its words.
    const doc = rebuild(json, schema, MAX_NESTING);
    // A repair can nest deeper than it was given: those words where they were
    // cut, a list item for a paragraph in a list, a row and a cell for one in
    // a table. Rebuilt once more, from itself, cut at KEPT_NESTING: the words
    // placed anew there fit.
    const built: unknown = doc.toJSON();
    return {
      doc: nestsDeeperThan(built, MAX_NESTING) ? rebuild(built, schema, KEPT_NESTING) : doc,
      repaired: true,
    };
  }
}
