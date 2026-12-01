import { Mark, Node as ProseMirrorNode, type NodeType, type Schema } from '@tiptap/pm/model';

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

/**
 * Fit converted children to `type`: a textblock takes only inline nodes (block
 * children are reduced to their text), a container takes only blocks (runs of
 * inline nodes are wrapped in a paragraph), and marks the type does not allow
 * are removed.
 */
function fitChildren(
  type: NodeType,
  children: ProseMirrorNode[],
  schema: Schema,
): ProseMirrorNode[] {
  if (type.inlineContent) {
    return children
      .flatMap((child) =>
        child.isInline ? [child] : child.textContent ? [schema.text(child.textContent)] : [],
      )
      .map((child) => child.mark(child.marks.filter((mark) => type.allowsMarkType(mark.type))));
  }

  const fitted: ProseMirrorNode[] = [];
  let run: ProseMirrorNode[] = [];
  const flush = () => {
    if (run.length > 0) fitted.push(schema.node('paragraph', null, run));
    run = [];
  };
  for (const child of children) {
    if (child.isInline) run.push(child);
    else {
      flush();
      fitted.push(child);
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

  for (const build of [
    () => type.createChecked(attrs, children, marks),
    () => type.createAndFill(attrs, children, marks),
  ]) {
    try {
      const built = build();
      if (built) {
        built.check();
        return [built];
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
    const blocks = isRecord(json)
      ? asArray(json['content']).flatMap((child) => repair(child, schema))
      : [];
    const doc =
      schema.topNodeType.createAndFill(null, fitChildren(schema.topNodeType, blocks, schema)) ??
      (schema.topNodeType.createAndFill() as ProseMirrorNode);
    return { doc, repaired: true };
  }
}
