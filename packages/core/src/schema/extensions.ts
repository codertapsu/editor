import { getSchema, type AnyExtension, type Extensions } from '@tiptap/core';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TextAlign } from '@tiptap/extension-text-align';
import type { Schema } from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';

import { linkHref } from '../safety.js';

import { Indent } from './attributes.js';
import { PaletteColor, PaletteHighlight, PaletteTextStyle } from './colors.js';
import { DividerStyle } from './divider-style.js';
import { LinkHrefs } from './link-hrefs.js';
import { KeepStoredMarks } from './stored-marks.js';
import { TablePresentation } from './table-presentation.js';
import {
  Carousel,
  Step,
  Steps,
  StepTitle,
  Tab,
  TableOfContents,
  Tabs,
  TabTitle,
} from './blocks.js';
import { Callout, EmbedNode, FileNode, ImageNode, Mention, VideoNode } from './nodes.js';

/**
 * Options that change how the editor BEHAVES, never what the schema is.
 *
 * Everything that shapes the schema — heading levels, nested task items,
 * multicolour highlight, which nodes carry `textAlign`, persisted `open` on
 * details — is fixed here, because the client editors and the server must build
 * the exact same schema: the Yjs binding deletes content its schema cannot
 * build.
 */
export interface SchemaExtensionOptions {
  /** ProseMirror history. Off when collaborating: Yjs owns undo then. Default true. */
  undoRedo?: boolean;
  /** Drag-to-resize table columns (fine pointers only, in the UI). Default false. */
  resizableTables?: boolean;
  /**
   * Wrap individual extensions by name — e.g. add a node view or a keyboard
   * shortcut. The wrapper must not change the node's schema.
   */
  extend?: Partial<Record<string, (extension: AnyExtension) => AnyExtension>>;
}

export function createSchemaExtensions(options: SchemaExtensionOptions = {}): Extensions {
  const extensions: AnyExtension[] = [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        // Only what safeHref allows, and a bare host or email address autolink
        // and paste find (made https, mailto): never ftp, sms, xmpp or a
        // relative path, which the read view would drop. Parsing, rendering
        // and setLink check the same, and so does a paste over a selection,
        // which links it after asking shouldAutoLink alone.
        isAllowedUri: (url) => linkHref(url) !== null,
        shouldAutoLink: (url) => linkHref(url) !== null,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
      ...(options.undoRedo === false ? { undoRedo: false } : {}),
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Table.configure({ resizable: options.resizableTables ?? false }),
    TableRow,
    TableHeader,
    TableCell,
    TablePresentation,
    DividerStyle,
    Details.configure({ persist: true }),
    DetailsSummary,
    DetailsContent,
    // As palette tokens, never inline styles (colors.ts).
    PaletteHighlight.configure({ multicolor: true }),
    PaletteTextStyle,
    PaletteColor,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Indent,
    Callout,
    ImageNode,
    VideoNode,
    FileNode,
    EmbedNode,
    Mention,
    Carousel,
    Tabs,
    Tab,
    TabTitle,
    Steps,
    Step,
    StepTitle,
    TableOfContents,
    // Behaviour only: the marks set for the next character outlive a
    // collaborator's change (stored-marks.ts), and links pasted or set are
    // stored where linkHref points them (link-hrefs.ts).
    KeepStoredMarks,
    LinkHrefs,
  ];

  const wrappers = options.extend ?? {};
  return extensions.map((extension) => wrappers[extension.name]?.(extension) ?? extension);
}

let defaultExtensions: Extensions | null = null;
let defaultSchema: Schema | null = null;

/** The default extension set, built once. Renderers use it; editors build their own. */
export function getSchemaExtensions(): Extensions {
  defaultExtensions ??= createSchemaExtensions();
  return defaultExtensions;
}

/** The document schema shared by every editor, renderer and the server. */
export function getEditorSchema(): Schema {
  defaultSchema ??= getSchema(getSchemaExtensions());
  return defaultSchema;
}
