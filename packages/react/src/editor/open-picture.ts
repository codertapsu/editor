import type { ImagePolicy } from '../models/image-policy.model.js';

import { keptSize, paintPicture, type PictureEdit, type Size } from './picture-edit.js';

/** A stored picture, there to be painted and read again. */
export interface OpenPicture extends Size {
  image: HTMLImageElement;
  /** Its type, as it was sent. */
  type: string;
  /** Lets go of it. */
  close: () => void;
}

/**
 * Loads a stored picture as its own bytes: only so may the page read again
 * what it painted, where the picture comes from another address. Asked for
 * anew, as a copy kept from a plain `<img>` may have come without that leave.
 * Rejects where it cannot be: no connection, no leave, nothing a browser can
 * show.
 */
export async function openPicture(src: string, signal: AbortSignal): Promise<OpenPicture> {
  const answer = await fetch(src, { signal, cache: 'reload', credentials: 'same-origin' });
  if (!answer.ok) {
    throw new Error(`The picture answered ${answer.status}`);
  }
  const bytes = await answer.blob();
  const address = URL.createObjectURL(bytes);
  const close = () => URL.revokeObjectURL(address);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    signal.throwIfAborted();
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) {
      throw new Error('The picture has no size of its own');
    }

    return { image, width, height, type: bytes.type.split(';')[0]?.trim().toLowerCase() ?? '', close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Whether some of what is painted can be seen through: looked for in a small copy, as it is only asked of a whole picture. */
function seenThrough(canvas: HTMLCanvasElement): boolean {
  const small = document.createElement('canvas');
  small.width = 64;
  small.height = 64;
  const context = small.getContext('2d', { willReadFrequently: true });
  if (!context) {
    return true;
  }
  context.drawImage(canvas, 0, 0, 64, 64);
  const { data } = context.getImageData(0, 0, 64, 64);
  for (let at = 3; at < data.length; at += 4) {
    if ((data[at] ?? 255) < 250) {
      return true;
    }
  }

  return false;
}

/** The longest side a picture is saved with where the page's policy names none, as ImagePolicy says. */
const SHARP = 2048;
/** And at most, whatever it says: a phone has no larger canvas to give. */
const LONGEST = 4096;

const longestFor = (policy: ImagePolicy | false | undefined): number =>
  policy === false ? LONGEST : Math.min(LONGEST, Math.max(1, Math.floor(policy?.maxEdge || SHARP)));

/**
 * The picture as it was edited, as a file: a photo as a JPEG, one that can be
 * seen through as a PNG, and a PNG as one again, for its sharp lines. Its size
 * is that of what is kept of it, scaled down to the page's policy. Rejects
 * where the browser cannot write it.
 */
export async function savePicture(
  picture: OpenPicture,
  edit: PictureEdit,
  policy: ImagePolicy | false | undefined,
): Promise<File> {
  const size = keptSize(picture, edit, longestFor(policy));
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Nothing to paint on');
  }
  paintPicture(context, picture.image, picture, edit, edit.frame, size);
  const png = picture.type === 'image/png' || (picture.type !== 'image/jpeg' && seenThrough(canvas));
  const type = png ? 'image/png' : 'image/jpeg';
  const made = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.92));
  // The canvas's memory goes back at once: a phone has little to spare.
  canvas.width = 0;
  canvas.height = 0;
  if (!made) {
    throw new Error('The browser wrote no picture');
  }

  return new File([made], png ? 'picture.png' : 'picture.jpg', { type });
}
