import { dividerVariant } from './divider-style.js';
import { getEditorSchema } from './extensions.js';
import { imageRadius, mediaAlign, mediaFit, mediaFlag, videoControls } from './nodes.js';
import { paletteToken } from './palette.js';
import { cellVerticalAlign, tableOption } from './table-presentation.js';

/**
 * Version of the document schema, stamped on every stored document (the zdoc
 * envelope, the collaboration doc's metadata and the HTML root) so a reader
 * can tell whether it understands what it is holding.
 *
 * ADDITIVE ONLY. Adding a node, mark or attribute bumps this number; renaming
 * or removing one is forbidden. The Yjs binding deletes shared content its
 * schema cannot build — and that deletion syncs to every collaborator — so a
 * client must never meet a document written by a schema it only half knows.
 * An older client opens a newer document read-only instead.
 *
 * 1: the first zdoc schema. 2: carousel, tabs, steps, table of contents;
 * media alignment, image radius and video playback settings; table
 * borders and density, cell colours and vertical alignment; divider styles.
 */
export const SCHEMA_VERSION = 2;

/**
 * What each schema version after the first added, with the version that
 * added it: node types, and attributes of node types that already existed.
 * Everything not listed is schema 1. Attributes added later default to null
 * (y-tiptap removes a null attribute rather than storing it), so "present"
 * means "needs that version".
 */
export interface SchemaAdditions {
  nodes: Readonly<Record<string, number>>;
  attrs: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export const SCHEMA_ADDITIONS: SchemaAdditions = {
  attrs: {
    image: { align: 2, radius: 2 },
    video: { align: 2, fit: 2, controls: 2, loop: 2, muted: 2, autoplay: 2 },
    embed: { align: 2 },
    table: { borderless: 2, compact: 2 },
    tableCell: { background: 2, color: 2, verticalAlign: 2 },
    tableHeader: { background: 2, color: 2, verticalAlign: 2 },
    horizontalRule: { variant: 2, color: 2 },
  },
  nodes: {
    carousel: 2,
    tabs: 2,
    tab: 2,
    tabTitle: 2,
    steps: 2,
    step: 2,
    stepTitle: 2,
    tableOfContents: 2,
  },
};

/** The newest schema this build knows of. */
export function newestSchema(): number {
  let newest = SCHEMA_VERSION;
  for (const version of Object.values(SCHEMA_ADDITIONS.nodes)) {
    newest = Math.max(newest, version);
  }
  for (const attrs of Object.values(SCHEMA_ADDITIONS.attrs)) {
    for (const version of Object.values(attrs)) {
      newest = Math.max(newest, version);
    }
  }
  return newest;
}

/**
 * The version that added a node type, or one of its attributes; 1 for the
 * rest of this schema. A node type or an attribute this schema does not
 * have at all comes from a newer one: newer than the newest this build
 * knows, so it raises a stamp rather than being stripped.
 */
export function introducedIn(type: string, attr?: string): number {
  const listed = attr === undefined ? SCHEMA_ADDITIONS.nodes[type] : SCHEMA_ADDITIONS.attrs[type]?.[attr];
  if (listed !== undefined) {
    return listed;
  }

  const known = getEditorSchema().nodes[type];
  if (!known || (attr !== undefined && !Object.hasOwn(known.spec.attrs ?? {}, attr))) {
    return newestSchema() + 1;
  }
  return 1;
}

type Drawn = (value: unknown) => unknown;

const CELL: Readonly<Record<string, Drawn>> = {
  background: paletteToken,
  color: paletteToken,
  verticalAlign: cellVerticalAlign,
};

/**
 * How each node draws a stored value of each attribute SCHEMA_ADDITIONS
 * lists: through the helper its renderHTML uses, so null wherever it draws
 * as schema 1 did (the default, an "off" value, or junk). Such values stay
 * stored as they are, so widening one of these helpers (drawing a value it
 * drew as nothing) is a schema change: bump SCHEMA_VERSION with it.
 */
const DRAWN: Readonly<Record<string, Readonly<Record<string, Drawn>>>> = {
  image: { align: mediaAlign, radius: imageRadius },
  video: {
    align: mediaAlign,
    fit: mediaFit,
    controls: videoControls,
    loop: mediaFlag,
    muted: mediaFlag,
    autoplay: mediaFlag,
  },
  embed: { align: mediaAlign },
  table: { borderless: tableOption, compact: tableOption },
  tableCell: CELL,
  tableHeader: CELL,
  horizontalRule: { variant: dividerVariant, color: paletteToken },
};

/**
 * The schema an attribute's value needs: its version's, unless the node
 * draws it as schema 1 does (align 'left', loop false, radius 0, a divider's
 * 'solid'…), which a schema-1 reader shows the same and needs no stamp.
 */
export function attributeSchema(type: string, attr: string, value: unknown): number {
  if (value === null || value === undefined) {
    return 1;
  }
  const since = introducedIn(type, attr);
  const drawn = DRAWN[type]?.[attr];
  return since > 1 && drawn && drawn(value) === null ? 1 : since;
}

/**
 * The lowest schema version that can hold a (schema-valid) document: the
 * stamp it should carry, in the envelope, in a collaboration doc and on its
 * HTML. A document using nothing newer stays at 1, so a client on schema 1
 * keeps editing it even after the schema has grown.
 *
 * Stamp from validated content (toValidDoc): in raw JSON, a node type or an
 * attribute this schema does not have counts as newer than any it knows,
 * as a newer client's would, so a stray attribute would stamp it newer.
 * createEnvelope, docToHtml and seedYDoc validate first.
 */
export function requiredSchema(doc: unknown): number {
  let version = 1;
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) {
      return;
    }
    const { type, attrs, content } = node as { type?: unknown; attrs?: unknown; content?: unknown };
    if (typeof type === 'string') {
      version = Math.max(version, introducedIn(type));
      if (typeof attrs === 'object' && attrs !== null) {
        for (const [key, value] of Object.entries(attrs)) {
          version = Math.max(version, attributeSchema(type, key, value));
        }
      }
    }
    if (Array.isArray(content)) {
      content.forEach(visit);
    }
  };
  visit(doc);
  return version;
}
