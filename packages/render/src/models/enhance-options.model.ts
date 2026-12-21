/** How enhanceRichContent wires a read view. */
export interface EnhanceRichContentOptions {
  /**
   * Whether the picture viewer adds an entry to the browser's history, so
   * that Back closes it: on unless false. Off for a host that manages its
   * history itself.
   */
  viewerHistory?: boolean;
}
