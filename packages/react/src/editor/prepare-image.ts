import type { ImagePolicy } from '../models/image-policy.model.js';

import { bareType, fileType } from './file-types.js';

/** What a host's policy leaves out, and the whole policy for a host that gives none (EditorHost.imagePolicy). */
export const DEFAULT_IMAGE_POLICY: Readonly<Required<ImagePolicy>> = {
  maxEdge: 2048,
  quality: 0.82,
  type: 'image/jpeg',
};

/**
 * Pictures smaller than this, in bytes, go as they are: there is little to
 * gain, and a small picture encoded again is as often larger than smaller.
 */
export const SMALL_IMAGE_SIZE = 100 * 1024;

// Photos, encoded again to the policy's type. A HEIC or HEIF photo only
// where the browser can read one: elsewhere it fails to decode, and goes as
// it is, as anything the browser cannot read does.
const PHOTOS: ReadonlySet<string> = new Set(['image/jpeg', 'image/heic', 'image/heif']);
// Pictures that keep their type, for their transparency and their crisp
// text (a screenshot): only ever scaled down, and only when too large.
const KEPT: ReadonlySet<string> = new Set(['image/png', 'image/webp']);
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
  const { maxEdge, quality, type } = policy;

  return {
    maxEdge:
      typeof maxEdge === 'number' && Number.isFinite(maxEdge) && maxEdge >= 1
        ? Math.floor(maxEdge)
        : DEFAULT_IMAGE_POLICY.maxEdge,
    quality: typeof quality === 'number' && quality > 0 && quality <= 1 ? quality : DEFAULT_IMAGE_POLICY.quality,
    type: type === 'image/jpeg' || type === 'image/webp' ? type : DEFAULT_IMAGE_POLICY.type,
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
 * Whether `prepareImage` may make anything of `file` under `policy`, known
 * without reading it: a policy at all (not `false`), a photo or a PNG or
 * WebP picture (by `fileType`, so a HEIC photo that came with no type too)
 * of 100 KB or more (SMALL_IMAGE_SIZE), and a browser that can decode one.
 * When it may not, the file goes as it is, at once: nothing is shown as
 * being prepared.
 */
export function canPrepare(file: File, policy: ImagePolicy | false | undefined): boolean {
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

/**
 * Whether a WebP picture moves: its extended header, "VP8X", says so (its
 * animation flag), or an animation chunk, "ANIM", comes before its picture.
 * A simple WebP, whose picture is a lossy "VP8 " or a lossless "VP8L"
 * chunk, never moves. Each chunk is its name, in four bytes, its size, in
 * four more (the low byte first), and its data, padded to an even length.
 */
async function webpMoves(file: File): Promise<boolean> {
  const header = await bytesAt(file, 0, 12);
  if (ascii(header, 0, 4) !== 'RIFF' || ascii(header, 8, 4) !== 'WEBP') {
    return false;
  }
  for (let at = 12; at + 8 <= file.size;) {
    const chunk = await bytesAt(file, at, 9);
    const name = ascii(chunk, 0, 4);
    if (name === 'ANIM' || (name === 'VP8X' && ((chunk[8] ?? 0) & 0x02) !== 0)) {
      return true;
    }
    if (name === 'VP8 ' || name === 'VP8L') {
      return false;
    }
    const size = new DataView(chunk.buffer).getUint32(4, true);
    at += 8 + size + (size % 2);
  }

  return false;
}

/**
 * Whether a JPEG photo carries Exif: an APP1 segment whose data starts with
 * "Exif" and two zero bytes, where a camera writes where and when the photo
 * was taken, and with what. Only the segments' headers are read, from the
 * file's start to its picture's data ("SOS"): each segment is a marker, a
 * 0xFF byte and its own, then, for all but the few markers that stand
 * alone, its length, in two bytes, which counts them and its data.
 */
async function carriesExif(file: File): Promise<boolean> {
  const start = await bytesAt(file, 0, 2);
  if (start[0] !== 0xff || start[1] !== 0xd8) {
    return false;
  }
  for (let at = 2; at + 4 <= file.size;) {
    const header = await bytesAt(file, at, 10);
    const marker = header[1] ?? 0;
    // No marker where one should be, or the picture's data, or its end.
    if (header[0] !== 0xff || marker === 0xda || marker === 0xd9) {
      return false;
    }
    if (marker === 0xe1 && ascii(header, 4, 6) === 'Exif\0\0') {
      return true;
    }
    if (marker === 0xff) {
      // A byte that fills the space before a marker.
      at += 1;
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      // A marker that stands alone, with no length.
      at += 2;
    } else {
      at += 2 + (((header[2] ?? 0) << 8) | (header[3] ?? 0));
    }
  }

  return false;
}

/**
 * A picture made ready to upload under `policy` (EditorHost.imagePolicy;
 * DEFAULT_IMAGE_POLICY's fields for what it leaves out), or `file` itself
 * when there is nothing to make of it. Never rejects: whatever goes wrong
 * on the way, the original goes, never an error.
 *
 * Loaded with what sends files (loadUploadEngine), in a chunk of its own:
 * what decodes, scales and encodes pictures is no part of the editor's
 * first load.
 *
 * A photo (a JPEG; a HEIC or HEIF photo where the browser can decode one,
 * known by its name when it came with no type) is decoded the right way up
 * (`imageOrientation: 'from-image'`, from its metadata), scaled down so its
 * long edge is at most `maxEdge`, and encoded to the policy's `type` at its
 * `quality`, or as a JPEG where the browser cannot write that type. Being
 * encoded again, it leaves its metadata behind, where it was taken
 * included: that is part of the point. The original is kept when
 * the result is larger and the photo was not scaled, unless few browsers
 * would show the original (HEIC, HEIF), or it is a JPEG that carries Exif:
 * where a photo was taken never leaves the device, even at the cost of a
 * larger file.
 *
 * A PNG or a WebP picture keeps its type, for its transparency and its
 * crisp text: it is scaled down, and encoded again, only when its long edge
 * is over `maxEdge`; otherwise it goes as it is. One that moves (an
 * animated PNG or WebP) goes as it is, as a GIF does: drawn, it would keep
 * only its first frame.
 *
 * Never touched: a GIF (it may move), an SVG (it has no pixels to scale), a
 * picture under 100 KB, and anything the browser cannot decode.
 *
 * The File made has the new type's extension in its name ("photo.heic"
 * goes as "photo.jpg"; a name keeps its own when the type stays), and a bare
 * MIME type (`bareType`), as every File the editor makes has.
 */
export async function prepareImage(file: File, policy: ImagePolicy | false | undefined): Promise<File> {
  if (!canPrepare(file, policy)) {
    return file;
  }
  const { maxEdge, quality, type: photoType } = policyOf(policy || {});
  const type = fileType(file);
  const photo = PHOTOS.has(type);
  let bitmap: ImageBitmap | null = null;
  try {
    // One that moves goes as it is, known before anything is decoded.
    if ((type === 'image/png' && (await pngMoves(file))) || (type === 'image/webp' && (await webpMoves(file)))) {
      return file;
    }
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const long = Math.max(bitmap.width, bitmap.height);
    const scaled = long > maxEdge;
    if (!photo && !scaled) {
      return file;
    }
    const ratio = scaled ? maxEdge / long : 1;
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    let target = photo ? photoType : type;
    let blob = await encode(bitmap, width, height, target, quality);
    // A browser that cannot write the type asked for writes a PNG instead,
    // the wrong type, and far larger than any photo: a photo goes as a JPEG
    // then, which every browser writes, at the policy's quality.
    if (photo && target !== 'image/jpeg' && blob && bareType(blob.type) !== target) {
      target = 'image/jpeg';
      blob = await encode(bitmap, width, height, target, quality);
    }
    if (!blob || bareType(blob.type) !== target) {
      return file;
    }
    // Larger, and not scaled: the original goes instead, unless few browsers
    // would show it, or it says where it was taken.
    if (
      !scaled &&
      blob.size > file.size &&
      !UNSHOWN.has(type) &&
      !(type === 'image/jpeg' && (await carriesExif(file)))
    ) {
      return file;
    }

    return new File([blob], target === type ? file.name : renamed(file.name, target), {
      type: target,
      lastModified: file.lastModified,
    });
  } catch {
    // Could not be read, decoded (a type the browser does not read), drawn
    // or encoded: the original goes.
    return file;
  } finally {
    bitmap?.close();
  }
}
