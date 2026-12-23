/** The part of a Storage that keeps where a video or a sound file was stopped. */
export type PlaceStorage = Pick<Storage, 'getItem' | 'setItem'>;
