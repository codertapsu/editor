/**
 * The part of a Storage the editor uses: where it keeps the recent emoji,
 * the drafts, and the place each video and sound file was stopped at.
 * `removeItem` is optional: without it, a draft that goes is overwritten
 * with an empty string instead.
 */
export type EditorStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;
