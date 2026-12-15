/** What the tabs' view (TabsView) says itself. */
export interface TabsViewOptions {
  /** An untitled tab's name, with its `{{ number }}`: the read view's (rich-content.tab). */
  names: () => { tab: string };
}
