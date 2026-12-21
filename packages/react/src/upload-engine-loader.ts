import type { createUploadEngine } from './upload-engine.js';

// One load for every editor on the page; null again after a load that
// failed, so that the next file asks for it again.
let loading: Promise<typeof createUploadEngine> | null = null;

/**
 * What sends files (createUploadEngine), loaded with the first file that
 * goes: it checks each file, draws its card, makes a picture smaller,
 * uploads it, and puts its block in, so none of it is part of the editor's
 * first load, where only what takes a paste or a drop stays, so that it
 * answers at once. Its chunk is named "editor-uploads" for webpack, as the
 * editor's other chunks are named. Files that go while it loads wait for
 * the same load. One that fails (the connection dropped) is not kept: the
 * next file asks for it again.
 */
export function loadUploadEngine(): Promise<typeof createUploadEngine> {
  loading ??= import(/* webpackChunkName: "editor-uploads" */ './upload-engine.js').then(
    (module) => module.createUploadEngine,
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );

  return loading;
}
