// yjs declares its types as ESM only, so the CommonJS build (module node16)
// rejects this import (TS1479) though yjs ships a CJS build that require()
// loads fine. A no-op for the ESM build.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment -- @ts-expect-error would fail the ESM build
// @ts-ignore TS1479
import * as Y from 'yjs';

type Json = Record<string, unknown>;

/**
 * The shared types a Yoopta collaboration binding writes:
 * `blockOrder` (Y.Array of block ids), `blockMeta` (Y.Map of Y.Maps: type,
 * depth, align) and `blockContents` (Y.Map of one Y.XmlFragment per block).
 */
export const LEGACY_ROOTS = ['blockOrder', 'blockMeta', 'blockContents'] as const;

function parseProps(raw: unknown): Json | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Json) : undefined;
  } catch {
    return undefined;
  }
}

function elementToSlate(element: Y.XmlElement): Json {
  const attrs = element.getAttributes() as Record<string, unknown>;
  const id = typeof attrs['id'] === 'string' ? attrs['id'] : undefined;
  // Props are stored JSON-serialized and read back NESTED under `props`, as
  // every Yoopta renderer expects. (The server used to spread them onto the
  // element, where a prop named `id` or `type` overwrote the element's own.)
  const props = parseProps(attrs['props']);
  return {
    type: element.nodeName,
    ...(id ? { id } : {}),
    ...(props ? { props } : {}),
    children: fragmentToSlate(element),
  };
}

function textToSlate(text: Y.XmlText): Json[] {
  const deltas = text.toDelta() as { insert: unknown; attributes?: Json }[];
  if (deltas.length === 0) {
    return [{ text: '' }];
  }

  return deltas.map((delta) => {
    if (typeof delta.insert === 'string') {
      return { text: delta.insert, ...(delta.attributes ?? {}) };
    }
    // An inline element (mention, link) is embedded in the text.
    if (delta.insert instanceof Y.XmlElement) {
      return elementToSlate(delta.insert);
    }
    return { text: '' };
  });
}

function fragmentToSlate(fragment: Y.XmlFragment | Y.XmlElement): Json[] {
  const nodes: Json[] = [];
  for (const child of fragment.toArray()) {
    if (child instanceof Y.XmlElement) {
      nodes.push(elementToSlate(child));
    } else if (child instanceof Y.XmlText) {
      nodes.push(...textToSlate(child));
    }
  }
  // Slate needs at least one child.
  return nodes.length > 0 ? nodes : [{ text: '' }];
}

/**
 * A note's legacy (Yoopta) Y.Doc as a Yoopta value keyed by block id, ready
 * for yooptaToDoc — or null when the doc holds no blocks.
 */
export function yooptaFromYDoc(ydoc: Y.Doc): Json | null {
  const ids = ydoc.getArray<string>('blockOrder').toArray();
  if (ids.length === 0) {
    return null;
  }

  const metas = ydoc.getMap<Y.Map<unknown>>('blockMeta');
  const contents = ydoc.getMap<Y.XmlFragment>('blockContents');
  const value: Json = {};

  ids.forEach((id, order) => {
    if (typeof id !== 'string' || id in value) {
      return;
    }
    const meta = metas.get(id);
    const fragment = contents.get(id);
    const type = meta?.get('type');
    const depth = meta?.get('depth');
    const align = meta?.get('align');

    value[id] = {
      id,
      type: typeof type === 'string' ? type : 'Paragraph',
      value:
        fragment instanceof Y.XmlFragment
          ? fragmentToSlate(fragment)
          : [{ type: 'paragraph', children: [{ text: '' }] }],
      meta: {
        order,
        depth: typeof depth === 'number' ? depth : 0,
        ...(typeof align === 'string' ? { align } : {}),
      },
    };
  });

  return value;
}
