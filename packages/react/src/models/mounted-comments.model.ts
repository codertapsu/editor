/** The comments on a read view, once mounted (mountComments). */
export interface MountedComments {
  /** Opens them, at one thread where it is named: from the page's own button, or a notice's link. */
  open(threadId?: string): void;
  /** The read view was drawn anew: the passages are looked for, and marked, again. */
  refresh(): void;
  /** Takes them away: the read view is as it was drawn. */
  destroy(): void;
}
