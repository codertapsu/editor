/**
 * The part of a Storage the editor uses: where it keeps the recent emoji and
 * the drafts. `removeItem` is optional: without it, a draft that goes is
 * overwritten with an empty string instead.
 */
export type EditorStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;
