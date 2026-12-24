import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** A block of the document, and where it starts in it. */
export interface Block {
  node: ProseMirrorNode;
  pos: number;
}
