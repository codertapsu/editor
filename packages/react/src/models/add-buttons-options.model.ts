/** What the buttons that add a step or a tab at a block's end (AddButtons) say, and when they show. */
export interface AddButtonsOptions {
  /** Their names in the editor's language: "Thêm bước", and the "＋" tab's "Thêm thẻ". Read as they are drawn. */
  words: () => { step: string; tab: string };
  /** Whether a step, or a tab, may be added now: the profile has the block, and schema 2 may be written. */
  offer: () => { steps: boolean; tabs: boolean };
}
