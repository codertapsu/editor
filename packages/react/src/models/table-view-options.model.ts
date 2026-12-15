/** What a table's controls on touch (its view, table-view.ts) say, what their buttons do, and whether they may. */
export interface TableViewOptions {
  /** Their words in the editor's language, read as they are drawn and again on each language change. */
  words: () => {
    /** "Hàng", beside a "＋" on the bar under the table: the dock's word for the same. */
    row: string;
    /** "Thêm hàng", that button's name: it holds its words. */
    addRow: string;
    /** "Cột", beside the other "＋" on the bar. */
    column: string;
    /** "Thêm cột", that button's name. */
    addColumn: string;
    /** "Bảng", on the handle that opens the table's sheet. */
    handle: string;
    /** "Tuỳ chọn bảng", the handle's name. */
    options: string;
  };
  /** What the buttons do, given where the table starts; the sheet also gets its handle, for focus to go back to. */
  actions: () => {
    addRow: (tablePos: number) => void;
    addColumn: (tablePos: number) => void;
    options: (tablePos: number, handle: HTMLElement) => void;
  };
  /** Whether the table may be changed from them now: the profile has tables. */
  offer: () => boolean;
}
