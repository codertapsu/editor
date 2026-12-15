import { Extension } from '@tiptap/core';
import { Fragment, type Mark, type Node as ProseMirrorNode, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import { linkHref } from '../safety.js';

/** `marks` with each link pointing where linkHref says, and none that it refuses. */
function hrefMarks(marks: readonly Mark[]): readonly Mark[] {
  let result = marks;
  for (const mark of marks) {
    if (mark.type.name !== 'link') {
      continue;
    }
    const written: unknown = mark.attrs['href'];
    const href = linkHref(written);
    if (href === written) {
      continue;
    }
    result = mark.removeFromSet(result);
    if (href) {
      result = mark.type.create({ ...mark.attrs, href }).addToSet(result);
    }
  }
  return result;
}

/**
 * `fragment` with each link stored where linkHref points it: a bare host as
 * https, an email address as mailto, as autolink stores them. The link
 * mark's parse rule keeps such an address as written, and refuses those
 * linkHref refuses. Only link marks change: a file's anchor is a node of its
 * own, whose same-origin address no link may have.
 */
export function withLinkHrefs(fragment: Fragment): Fragment {
  let changed = false;
  const children: ProseMirrorNode[] = [];
  fragment.forEach((child) => {
    const content = child.isLeaf ? child.content : withLinkHrefs(child.content);
    const marks = hrefMarks(child.marks);
    let next = content === child.content ? child : child.copy(content);
    if (marks !== child.marks) {
      next = next.mark(marks);
    }
    changed ||= next !== child;
    children.push(next);
  });
  return changed ? Fragment.from(children) : fragment;
}

/**
 * Links pasted, dropped or set (setLink, toggleLink) stored where linkHref
 * points them, as htmlToDoc stores HTML's.
 */
export const LinkHrefs = Extension.create({
  name: 'linkHrefs',

  // The link mark's own setLink and toggleLink store an address as written
  // once linkHref allows it: "example.com", a relative path. Tiptap takes each
  // command from the last extension, by priority, to name it; the mark's
  // priority (1000) puts these after it, in its place.
  addCommands() {
    return {
      setLink:
        (attributes) =>
        ({ chain }) => {
          const href = linkHref(attributes.href);
          return (
            href !== null &&
            chain()
              .setMark('link', { ...attributes, href })
              .setMeta('preventAutolink', true)
              .run()
          );
        },
      toggleLink:
        (attributes) =>
        ({ chain }) => {
          const href = attributes?.href ? linkHref(attributes.href) : null;
          if (attributes?.href && !href) {
            return false;
          }
          return chain()
            .toggleMark('link', href ? { ...attributes, href } : attributes, {
              extendEmptyMarkRange: true,
            })
            .setMeta('preventAutolink', true)
            .run();
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('linkHrefs'),
        props: {
          transformPasted: (slice) => {
            const content = withLinkHrefs(slice.content);
            return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
          },
        },
      }),
    ];
  },
});
