import type { JSONContent } from '@tiptap/core';
import {
  DOMParser as SchemaParser,
  DOMSerializer,
  type Fragment,
  type Node as ProseMirrorNode,
  Slice,
} from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';

import type { EditorMarkdown } from '../models/editor-markdown.model.js';
import type { EditorTemplate } from '../models/editor-template.model.js';
import { atSchema, isBlankDoc, readEditorContent } from '../rich-editor-value.js';

import { afterWhole } from './after-whole.js';
import { insertPoint } from './insert-block.js';
import { SAFE_INSERT } from './safe-insert.js';
import { closeUndoStep } from './undo-step.js';

type MarkdownLoader = () => Promise<EditorMarkdown>;

/**
 * The host's Markdown, by the loader it lends (EditorHost.markdown), for
 * the templates written in it: one request per loader, shared by every
 * editor it is lent to, and forgotten if it fails, so that the next list
 * asks again.
 */
const markdowns = new WeakMap<MarkdownLoader, Promise<EditorMarkdown>>();

export function loadMarkdown(loader: MarkdownLoader): Promise<EditorMarkdown> {
  let loading = markdowns.get(loader);
  if (!loading) {
    // A loader that throws, rather than rejects, fails the same way.
    loading = Promise.resolve()
      .then(loader)
      .catch((error: unknown) => {
        markdowns.delete(loader);
        throw error;
      });
    markdowns.set(loader, loading);
  }

  return loading;
}

/**
 * The templates the sheet lists, in the host's order, or null when the
 * host's answer is no list: each with an id, a name with words in it (a
 * blank one would be a row that says nothing) and content, an object or
 * Markdown, and Markdown only where the host lends it (`markdown`); or none,
 * where the host can be asked for it later (`loads`, EditorTemplates.load). A
 * description that is not a string, an object of translations say, is
 * taken as none: the sheet shows a description as text, and React cannot
 * draw an object there, so it would fail, and the editor with it.
 */
export function listedTemplates(answer: unknown, markdown: boolean, loads = false): EditorTemplate[] | null {
  if (!Array.isArray(answer)) {
    return null;
  }

  return answer
    .filter(
      (template: Partial<EditorTemplate> | null): template is EditorTemplate =>
        typeof template?.id === 'string' &&
        typeof template.name === 'string' &&
        template.name.trim() !== '' &&
        (typeof template.content === 'string'
          ? markdown
          : template.content === undefined
            ? loads
            : typeof template.content === 'object' && template.content !== null),
    )
    .map(({ id, name, description, own, content }) => ({
      id,
      name,
      ...(typeof description === 'string' ? { description } : {}),
      ...(own === true ? { own } : {}),
      ...(content === undefined ? {} : { content }),
    }));
}

/**
 * `doc` as a paste of it would come in, since a template goes in as a
 * paste would: written out as the editor's copy writes it, read back as its
 * paste reads it, with the schema's own serializer and parser (the editor
 * sets no clipboard serializer or parser of its own), whitespace kept as a
 * paste of the editor's own copy keeps it, then through each
 * transformPasted the editor has. So what a paste of the same content would
 * drop or put right goes the same way. The schema's parse rules check each
 * media source as safeMediaSrc does, so an image or a video with an unsafe
 * one goes, and a file is left as its name; an embed's address as safeHref
 * does, so an unsafe address goes and the embed stays, drawn by its
 * provider where the editor knows it; and they cut an embed's provider and
 * id to length. LinkHrefs takes an unsafe link off its words, and gives a
 * bare host its https: and a bare email address its mailto:, as linkHref
 * does; the schema ceiling lowers what the editor may not write now.
 */
function asPasted(editor: Editor, doc: JSONContent): JSONContent {
  const { schema, view } = editor;
  const document = view.dom.ownerDocument;
  const holder = document.createElement('div');
  holder.append(DOMSerializer.fromSchema(schema).serializeFragment(schema.nodeFromJSON(doc).content, { document }));
  let slice = new Slice(SchemaParser.fromSchema(schema).parse(holder, { preserveWhitespace: true }).content, 0, 0);
  view.someProp('transformPasted', (transform) => {
    slice = transform(slice, view, false);
  });

  return schema.topNodeType.create(null, slice.content).toJSON() as JSONContent;
}

/**
 * What a template puts in, as the editor may write it now (`allowed`, its
 * schema ceiling), and as a paste of it would come in (asPasted), which is
 * also what the sheet shows: an object read as any stored value is, so
 * cleaned as any stored document is (a node the editor does not know, one
 * nested too deep), then lowered; Markdown read through the host's
 * Markdown, chips and all, since the host wrote them. Null for a template
 * that holds nothing to put in (nothing the editor could read, or empty
 * lines alone, once cleaned), one written for a newer schema than this
 * build's, or Markdown without the host's Markdown.
 */
export function templateDoc(
  editor: Editor,
  template: EditorTemplate,
  allowed: number,
  markdown: EditorMarkdown | null,
): JSONContent | null {
  const { content } = template;
  let doc: JSONContent | null = null;
  try {
    if (typeof content !== 'string') {
      const stored = readEditorContent(content);
      // Written for a newer schema than this build's, which would put in what
      // it can read of it, losing the rest: not a template here, as version
      // history will not restore such a version (isRestorable).
      doc = stored.newer ? null : atSchema(stored.doc, allowed);
    } else if (markdown) {
      doc = markdown.markdownToDoc(content, { chips: () => true, ceiling: allowed });
    }
    doc &&= asPasted(editor, doc);
  } catch {
    // A host's Markdown that throws, or gives what the schema cannot hold, reads nothing.
    return null;
  }
  const blocks = doc?.content ?? [];

  return blocks.every((block) => block.type === 'paragraph' && isBlankDoc(block)) ? null : doc;
}

/** List items: one a template is asked from goes once it holds nothing but an empty line. */
const ITEMS = new Set(['listItem', 'taskItem']);

/**
 * What goes as a template goes in from `pos`: the list item `pos` is in,
 * when it holds nothing but one empty line (a ticked to-do too), or its
 * list, when that has no other item; a nested list goes from the item it
 * is in, which stays, and a list alone in a cell leaves the cell an empty
 * line. Null for an item with anything else (text, a chip or a picture in
 * its line, a second block, items under it), and outside an item: a cell
 * or a slide stays as it is.
 */
function emptiedItem(doc: ProseMirrorNode, pos: number): { from: number; to: number } | null {
  const $pos = doc.resolve(pos);
  const depth = $pos.depth - 1;
  const item = depth > 1 ? $pos.node(depth) : null;
  if (!item || !ITEMS.has(item.type.name) || item.childCount > 1 || $pos.parent.content.size > 0) {
    return null;
  }
  const whole = $pos.node(depth - 1).childCount > 1 ? depth : depth - 1;

  return { from: $pos.before(whole), to: $pos.after(whole) };
}

/**
 * Puts a template's document (templateDoc) in at `range`: what was typed
 * for it ("/query") taken out, then, in a list, a table or an image
 * slider, after the whole of it (afterWhole), never into an item, a cell
 * or a slide, since a template is a run of blocks to start from; elsewhere
 * as "+" or "/" puts a block in (insertPoint), after the line it was asked
 * from, or in place of an empty line there, still in a callout. The list
 * item it was asked from goes with it when that holds nothing but an empty
 * line, after "+" as after "/" (emptiedItem), and its list too when that
 * has no other item, the template in its place. Lowered once more to
 * `allowed`, which may be less than when the sheet drew it (someone on an
 * older editor came to the note). One transaction, an undo step of its
 * own, apart from the typing just before it and just after it, so one Undo
 * takes the whole template back, and the item with what was typed in it;
 * with a shared document it reaches the others as one change of this
 * person's, which Yjs's undo takes back as well. The caret goes to the end
 * of what went in. False when nothing went in: the document did not
 * change.
 */
export function insertTemplate(
  editor: Editor,
  doc: JSONContent,
  range: { from: number; to: number },
  allowed: number,
): boolean {
  let fragment: Fragment;
  try {
    const built = editor.schema.nodeFromJSON(atSchema(doc, allowed));
    built.check();
    fragment = built.content;
  } catch {
    return false;
  }
  const before = editor.state.doc;
  closeUndoStep(editor);
  editor
    .chain()
    .focus()
    .command(({ tr, commands }) => {
      if (range.from < range.to) {
        tr.delete(range.from, range.to);
      }
      // Outside a list, a table or a slider: with no table around it, whether it holds one is no matter.
      const at =
        afterWhole(tr.doc, range.from, fragment) ??
        insertPoint(tr.doc, range.from, (parent, from, to) => parent.canReplace(from, to, fragment), false);
      const gone = emptiedItem(tr.doc, range.from);
      if (!commands.insertContentAt({ from: at, to: at }, fragment, SAFE_INSERT)) {
        return false;
      }
      // Before the template, so where it was. A list going with its only item leaves the template in its
      // place, or, alone in a cell, an empty line: ProseMirror fills a cell it would leave empty.
      if (gone) {
        tr.delete(gone.from, gone.to);
      }

      return true;
    })
    .scrollIntoView()
    .run();
  closeUndoStep(editor);

  // The command says yes even when a filter (the schema ceiling) drops its
  // transaction: only a changed document is an insert.
  return editor.state.doc !== before;
}
