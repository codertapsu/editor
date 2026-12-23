import type { ImagePolicy } from '../models/image-policy.model.js';

import { bareType, fileType } from './file-types.js';
import { withoutLocation } from './without-location.js';

/** What a host's policy leaves out, and the whole policy for a host that gives none (EditorHost.imagePolicy). */
export const DEFAULT_IMAGE_POLICY: Readonly<Required<ImagePolicy>> = {
  maxEdge: 2048,
  quality: 0.82,
  type: 'image/jpeg',
  unreadable: 'refuse',
};

/**
 * Pictures smaller than this, in bytes, are not made smaller: there is
 * little to gain, and a small picture encoded again is as often larger than
 * smaller. They go as they are, with their location taken out.
 */
export const SMALL_IMAGE_SIZE = 100 * 1024;

// Photos, encoded again to the policy's type. A HEIC or HEIF photo only
// where the browser can read one: elsewhere it fails to decode, and goes as
// it is, as anything the browser cannot read does.
const PHOTOS: ReadonlySet<string> = new Set(['image/jpeg', 'image/heic', 'image/heif']);
// Pictures that keep their type, for their transparency and their crisp
// text (a screenshot): only ever scaled down, and only when too large.
const KEPT: ReadonlySet<string> = new Set(['image/png', 'image/webp']);
// Pictures only ever cleaned, never encoded again: a GIF, which may move.
const MOVING = 'image/gif';
// Pictures never touched, whatever they hold: an SVG, which is text, with no
// pixels to scale.
const UNTOUCHED: ReadonlySet<string> = new Set(['image/svg+xml']);
// The types few browsers show: a photo of one of these always goes in
// encoded again, even when the original was smaller.
const UNSHOWN: ReadonlySet<string> = new Set(['image/heic', 'image/heif']);
// The extension a picture's name gets for the type it was encoded to.
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
// The eight bytes every PNG file starts with.
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The host's policy, each field it left out, or gave as nothing the editor
 * can use (a quality of 5, an edge of -1), the default's.
 */
function policyOf(policy: ImagePolicy): Required<ImagePolicy> {
  const { maxEdge, quality, type, unreadable } = policy;

  return {
    maxEdge:
      typeof maxEdge === 'number' && Number.isFinite(maxEdge) && maxEdge >= 1
        ? Math.floor(maxEdge)
        : DEFAULT_IMAGE_POLICY.maxEdge,
    quality: typeof quality === 'number' && quality > 0 && quality <= 1 ? quality : DEFAULT_IMAGE_POLICY.quality,
    type: type === 'image/jpeg' || type === 'image/webp' ? type : DEFAULT_IMAGE_POLICY.type,
    unreadable: unreadable === 'send' ? 'send' : DEFAULT_IMAGE_POLICY.unreadable,
  };
}

/** `name` with the extension of `type` in place of its own: "photo.heic" as a JPEG is "photo.jpg". */
function renamed(name: string, type: string): string {
  const extension = EXTENSIONS[type];
  if (!extension) {
    return name;
  }
  const dot = name.lastIndexOf('.');

  return `${dot > 0 ? name.slice(0, dot) : name}.${extension}`;
}

/**
 * Draws `bitmap` over the whole of `context`'s canvas, smoothed as well as
 * the browser can, as a picture is scaled down. On white for a type without
 * transparency (JPEG): what was see-through would otherwise turn black.
 */
function draw(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  width: number,
  height: number,
  opaque: boolean,
): void {
  if (opaque) {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
}

/**
 * `bitmap` at `width` × `height`, encoded as `type` at `quality`: on an
 * OffscreenCanvas where the browser has one, which never touches the page,
 * else on a canvas made for it and never attached. Null when the browser
 * would not draw or encode it.
 */
async function encode(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  type: string,
  quality: number,
): Promise<Blob | null> {
  const opaque = type === 'image/jpeg';
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }
    draw(context, bitmap, width, height, opaque);

    return canvas.convertToBlob({ type, quality });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  draw(context, bitmap, width, height, opaque);

  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Whether `prepareImage` does anything with `file` under `policy`, known
 * without decoding it: a policy at all (not `false`), and a picture of
 * `type` other than an SVG, which is never touched. Its type is
 * its `fileType` (so a HEIC photo that came with no type too) unless the
 * caller read it from the file's first bytes (mediaTypeOf), as the
 * editor's uploads do for every picture and file. When it does not, the
 * file goes as it is, at once: nothing is shown as being prepared.
 */
export function canPrepare(file: File, policy: ImagePolicy | false | undefined, type = fileType(file)): boolean {
  return policy !== false && type.startsWith('image/') && !UNTOUCHED.has(type);
}

/**
 * Whether `prepareImage` may make `file` smaller under `policy`, known
 * without reading it: a policy at all, a photo or a PNG or WebP picture of
 * 100 KB or more (SMALL_IMAGE_SIZE), and a browser that can decode one. A
 * picture that may is measured against the host's limit once it was made
 * ready; any other at once, as it was picked, since what is taken out of
 * one that goes as it is never makes it much smaller.
 */
export function canShrink(file: File, policy: ImagePolicy | false | undefined): boolean {
  const type = fileType(file);

  return (
    policy !== false &&
    (PHOTOS.has(type) || KEPT.has(type)) &&
    file.size >= SMALL_IMAGE_SIZE &&
    typeof createImageBitmap === 'function'
  );
}

/** `length` bytes of `file` from `start`: fewer where the file ends sooner. */
async function bytesAt(file: File, start: number, length: number): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
}

/** `length` bytes of `bytes` from `start` as text, a character for each: the name of a chunk, a signature. */
function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}

/**
 * Whether a PNG picture moves (an animated PNG): its animation control
 * chunk, "acTL", comes before its first image data, "IDAT", as the format
 * has it. Only the chunks' headers are read, never their data: each chunk
 * is its length, in four bytes, its name, in four more, then its data and
 * a checksum of four bytes.
 */
async function pngMoves(file: File): Promise<boolean> {
  const signature = await bytesAt(file, 0, PNG_SIGNATURE.length);
  if (!PNG_SIGNATURE.every((byte, index) => signature[index] === byte)) {
    return false;
  }
  for (let at = PNG_SIGNATURE.length; at + 8 <= file.size;) {
    const header = await bytesAt(file, at, 8);
    const name = ascii(header, 4, 4);
    if (name === 'acTL') {
      return true;
    }
    if (name === 'IDAT' || name === 'IEND') {
      return false;
    }
    at += 12 + new DataView(header.buffer).getUint32(0);
  }

  return false;
}

/** What a picture's chunks say of it, read before it is decoded (chunksOf). */
interface Chunks {
  /** It moves: an animated PNG or WebP, which drawn would keep only its first frame. */
  moves: boolean;
  /** Its picture is lossless: a WebP's "VP8L", which is encoded again losslessly. */
  lossless: boolean;
}

/**
 * What a WebP picture's chunks say, up to its picture: it moves when its
 * extended header, "VP8X", says so (its animation flag), or an animation
 * chunk, "ANIM", comes before its picture; its picture is a lossy "VP8 "
 * or a lossless "VP8L" chunk. Each chunk is its name, in four bytes, its
 * size, in four more (the low byte first), and its data, padded to an even
 * length.
 */
async function webpChunks(file: File): Promise<Chunks> {
  const header = await bytesAt(file, 0, 12);
  if (ascii(header, 0, 4) !== 'RIFF' || ascii(header, 8, 4) !== 'WEBP') {
    return { moves: false, lossless: false };
  }
  for (let at = 12; at + 8 <= file.size;) {
    const chunk = await bytesAt(file, at, 9);
    const name = ascii(chunk, 0, 4);
    if (name === 'ANIM' || (name === 'VP8X' && ((chunk[8] ?? 0) & 0x02) !== 0)) {
      return { moves: true, lossless: false };
    }
    if (name === 'VP8 ' || name === 'VP8L') {
      return { moves: false, lossless: name === 'VP8L' };
    }
    const size = new DataView(chunk.buffer).getUint32(4, true);
    at += 8 + size + (size % 2);
  }

  return { moves: false, lossless: false };
}

/** What the chunks of `file`, of `type`, say: a PNG's or a WebP's; nothing for any other, or one that cannot be read. */
function chunksOf(file: File, type: string): Promise<Chunks> {
  const none: Chunks = { moves: false, lossless: false };
  const read =
    type === 'image/png'
      ? pngMoves(file).then((moves): Chunks => ({ moves, lossless: false }))
      : type === 'image/webp'
        ? webpChunks(file)
        : null;

  return read ? read.catch(() => none) : Promise.resolve(none);
}

/** `file` decoded the right way up (`imageOrientation: 'from-image'`, from its metadata); null where the browser cannot. */
async function decode(file: File): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') {
    return null;
  }
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return null;
  }
}

/**
 * `bitmap`, decoded from `file`, scaled down so its long edge is at most
 * `maxEdge`, and encoded as `type` at `quality`, as a File with the new
 * type's extension in its name ("photo.heic" goes as "photo.jpg"; a name
 * keeps its own when the type stays) and a bare MIME type (`bareType`), as
 * every File the editor makes has. As a JPEG, at the same quality, where
 * the browser cannot write `type` and `photo` says it may (it writes a PNG
 * instead: WebP on an older Safari). Null where the browser would not draw
 * or encode it as asked. Encoded again, it holds none of the metadata the
 * original had.
 */
async function encodeAgain(
  file: File,
  bitmap: ImageBitmap,
  type: string,
  photo: boolean,
  { maxEdge, quality }: Required<ImagePolicy>,
): Promise<File | null> {
  const long = Math.max(bitmap.width, bitmap.height);
  const ratio = long > maxEdge ? maxEdge / long : 1;
  const width = Math.max(1, Math.round(bitmap.width * ratio));
  const height = Math.max(1, Math.round(bitmap.height * ratio));
  let target = type;
  try {
    let blob = await encode(bitmap, width, height, target, quality);
    // A browser that cannot write the type asked for writes a PNG instead,
    // the wrong type, and far larger than any photo: a photo goes as a JPEG
    // then, which every browser writes, at the policy's quality.
    if (photo && target !== 'image/jpeg' && blob && bareType(blob.type) !== target) {
      target = 'image/jpeg';
      blob = await encode(bitmap, width, height, target, quality);
    }
    if (!blob || bareType(blob.type) !== target) {
      return null;
    }

    return new File([blob], target === fileType(file) ? file.name : renamed(file.name, target), {
      type: target,
      lastModified: file.lastModified,
    });
  } catch {
    return null;
  }
}

/**
 * A picture made ready to upload under `policy` (EditorHost.imagePolicy;
 * DEFAULT_IMAGE_POLICY's fields for what it leaves out): made smaller where
 * there is something to gain, and without where it was taken whichever way
 * it goes. `file` itself when there is nothing to make of it; null when it
 * may not go at all (below). Never rejects. A picture of `type`: its
 * `fileType` unless the caller read it from its bytes (mediaTypeOf).
 *
 * Loaded with what sends files (loadUploadEngine), in a chunk of its own:
 * what decodes, scales, encodes and cleans pictures is no part of the
 * editor's first load.
 *
 * Made smaller: a photo (a JPEG; a HEIC or HEIF photo where the browser can
 * decode one, known by its name when it came with no type) of 100 KB or
 * more is decoded the right way up, scaled down so its long edge is at most
 * `maxEdge`, and encoded to the policy's `type` at its `quality` (as a JPEG
 * where the browser cannot write that type). A PNG or a WebP picture keeps
 * its type, for its transparency and its crisp text: it is scaled down, and
 * encoded again, only when its long edge is over `maxEdge`; a lossless WebP
 * losslessly (at a quality of 1). Encoded again, a picture leaves all its
 * metadata behind. It goes so only when that made it smaller.
 *
 * As it is, with its location taken out in place (withoutLocation):
 * a picture under 100 KB; one that came out no smaller, encoded again,
 * scaled or not (unless few browsers would show the original: a HEIC or
 * HEIF photo); a PNG or WebP picture that needs no scaling, or that moves (an
 * animated PNG or WebP: drawn, it would keep only its first frame); a
 * picture of any other type (AVIF, TIFF, BMP); and one the browser cannot
 * decode or encode, a HEIC photo outside Safari say. One whose location
 * cannot be taken out that way (withoutLocation gives null: a container the
 * editor does not read, or cannot), fails closed, whatever its bytes show:
 * it is encoded again where the browser can decode it, as a photo is (a
 * PNG or WebP picture in its own type), even when it moves or comes out
 * larger; and where it cannot, it may not go at all (null), so that the
 * host's upload never gets it. `unreadable: 'send'` sends it as it is
 * instead, location and all.
 *
 * Only cleaned, never made smaller (`shrink: false`), as a picture sent as
 * a file is, which the person chose to send as it is: it goes as it is,
 * its location taken out in place; and where that cannot be, it fails
 * closed as any picture does, encoded again at its own size, or not at
 * all.
 *
 * Never encoded again: a GIF, as it may move. Its location is taken out in
 * place, and one the editor cannot read that way goes as it is.
 *
 * Never touched: an SVG (it has no pixels), and any picture with the policy
 * off (`false`), where it was taken included.
 */
export async function prepareImage(
  file: File,
  policy: ImagePolicy | false | undefined,
  { type = fileType(file), shrink = true }: { type?: string; shrink?: boolean } = {},
): Promise<File | null> {
  if (!canPrepare(file, policy, type)) {
    return file;
  }
  if (type === MOVING) {
    return (await withoutLocation(file)) ?? file;
  }
  const given = policyOf(policy || {});
  // Only cleaned: were it encoded again, at its own size, whatever its edge.
  const settings = shrink ? given : { ...given, maxEdge: Number.POSITIVE_INFINITY };
  const photo = PHOTOS.has(type);
  // Encoded again in its own type for its transparency (a PNG or a WebP
  // picture), else as a photo is: any other type only ever fails closed.
  const target = KEPT.has(type) ? type : settings.type;
  // Decoded and encoded once at most: undefined until it was.
  let bitmap: ImageBitmap | null | undefined;
  let made: File | null | undefined;
  // A lossless WebP picture is encoded again losslessly: at a quality of 1.
  let lossless = false;
  const again = async (): Promise<File | null> => {
    if (made === undefined) {
      bitmap = bitmap === undefined ? await decode(file) : bitmap;
      made = bitmap
        ? await encodeAgain(file, bitmap, target, !KEPT.has(type), lossless ? { ...settings, quality: 1 } : settings)
        : null;
    }

    return made;
  };
  // As it is, its location taken out; where that cannot be, encoded again, or not at all.
  const asItIs = async (): Promise<File | null> => {
    const cleaned = await withoutLocation(file);

    return cleaned ?? (settings.unreadable === 'send' ? file : await again());
  };
  try {
    // What its chunks say, known before anything is decoded: one that moves goes as it is.
    const chunks = await chunksOf(file, type);
    lossless = chunks.lossless;
    if (shrink && canShrink(file, policy) && !chunks.moves) {
      bitmap = await decode(file);
      const scaled = bitmap !== null && Math.max(bitmap.width, bitmap.height) > settings.maxEdge;
      if (bitmap && (photo || scaled)) {
        const smaller = await again();
        // No smaller, scaled or not: the original goes instead, however
        // large its edge (a screenshot drawn again as a canvas writes it is
        // often larger), unless few browsers would show it.
        if (smaller && (smaller.size < file.size || UNSHOWN.has(type))) {
          return smaller;
        }
      }
    }

    return await asItIs();
  } catch {
    // Whatever went wrong on the way: the original, as it would go as it is.
    return (await withoutLocation(file)) ?? (settings.unreadable === 'send' ? file : null);
  } finally {
    bitmap?.close();
  }
}
