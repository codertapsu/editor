/**
 * What the editor hands the host's `upload` with each file (EditorHost.upload).
 * A host written for the file alone ignores it and still works: its uploads
 * go in all the same, with a bar that shows only that something is happening.
 */
export interface UploadOptions {
  /**
   * What the file goes in as: a picture ('image'), a video ('video'), or a
   * file to download ('file'). 'audio' is for a sound the editor takes as
   * one; for now an audio file goes in as a file, and uploads as 'file'.
   */
  kind: 'image' | 'video' | 'audio' | 'file';
  /**
   * Aborted once the upload is no longer wanted: its Cancel was pressed, or
   * the editor was taken out. The upload should stop then. Whatever it
   * rejects with afterwards is taken as cancelled, never as a failure, and
   * whatever it resolves to is dropped.
   */
  signal: AbortSignal;
  /**
   * How much of the file has gone, from 0 to 1, as often as the host likes.
   * Calling it is optional: without it, the editor shows that the file is on
   * its way, but not how far.
   */
  onProgress: (fraction: number) => void;
}
