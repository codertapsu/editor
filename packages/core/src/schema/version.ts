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

/** The version that added a node type, or one of its attributes; 1 for the rest. */
export function introducedIn(type: string, attr?: string): number {
  if (attr === undefined) return SCHEMA_ADDITIONS.nodes[type] ?? 1;
  return SCHEMA_ADDITIONS.attrs[type]?.[attr] ?? 1;
}

/**
 * The lowest schema version that can hold a (schema-valid) document: the
 * stamp it should carry, in the envelope, in a collaboration doc and on its
 * HTML. A document using nothing newer stays at 1, so a client on schema 1
 * keeps editing it even after the schema has grown.
 */
export function requiredSchema(doc: unknown): number {
  let version = 1;
  const visit = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const { type, attrs, content } = node as { type?: unknown; attrs?: unknown; content?: unknown };
    if (typeof type === 'string') {
      version = Math.max(version, introducedIn(type));
      if (typeof attrs === 'object' && attrs !== null) {
        for (const [key, value] of Object.entries(attrs)) {
          if (value !== null && value !== undefined)
            version = Math.max(version, introducedIn(type, key));
        }
      }
    }
    if (Array.isArray(content)) content.forEach(visit);
  };
  visit(doc);
  return version;
}
