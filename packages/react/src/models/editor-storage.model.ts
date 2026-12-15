/** The part of a Storage the editor uses: where it keeps the recent emoji. */
export type EditorStorage = Pick<Storage, 'getItem' | 'setItem'>;
