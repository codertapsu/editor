/** What files pasted into the editor or dropped on it do (MediaDrop), and when. */
export interface MediaDropOptions {
  /**
   * Whether files may go in now: the profile offers media, and the host has
   * an upload service to send them to (EditorHost.upload). Read on each
   * paste, drop and drag; the editor must take edits too.
   */
  offer: () => boolean;
  /**
   * Puts the files in, in their order, at `pos`: where the selection ends,
   * for a paste; where they were dropped, for a drop.
   */
  take: (files: File[], pos: number) => void;
  /** Files came over the editor (true) or left it (false): its root shows where they would go. */
  dragging: (over: boolean) => void;
}
