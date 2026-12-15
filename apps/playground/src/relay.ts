import { seedYDoc } from '@codertapsu/editor-core/collab';
import type { JSONContent } from '@tiptap/core';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';

/** The origin of what the relay delivers, so that it is never sent back. */
const RELAYED = Symbol('relayed');

/** One copy of the shared document, with the awareness that carries its person's caret. */
export interface Peer {
  doc: Y.Doc;
  awareness: Awareness;
}

interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}

const peer = (): Peer => {
  const doc = new Y.Doc();
  return { doc, awareness: new Awareness(doc) };
};

/**
 * Two copies of one shared document in one page, joined as a server joins two devices: each change and
 * caret made in one reaches the other. While the line is down, both keep editing and what they send
 * waits; once it is back, it all arrives and the copies merge.
 */
export class Relay {
  public readonly left = peer();
  public readonly right = peer();
  private online = true;
  private readonly waiting: (() => void)[] = [];

  public constructor(seed: JSONContent) {
    seedYDoc(this.left.doc, seed);
    Y.applyUpdate(this.right.doc, Y.encodeStateAsUpdate(this.left.doc), RELAYED);
    this.join(this.left, this.right);
    this.join(this.right, this.left);
  }

  public setOnline(online: boolean): void {
    this.online = online;
    if (online) {
      this.waiting.splice(0).forEach((deliver) => deliver());
    }
  }

  private send(deliver: () => void): void {
    if (this.online) {
      deliver();
    } else {
      this.waiting.push(deliver);
    }
  }

  private join(from: Peer, to: Peer): void {
    from.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== RELAYED) {
        this.send(() => Y.applyUpdate(to.doc, update, RELAYED));
      }
    });
    from.awareness.on('update', ({ added, updated, removed }: AwarenessChanges, origin: unknown) => {
      if (origin !== RELAYED) {
        const update = encodeAwarenessUpdate(from.awareness, [...added, ...updated, ...removed]);
        this.send(() => applyAwarenessUpdate(to.awareness, update, RELAYED));
      }
    });
  }
}
