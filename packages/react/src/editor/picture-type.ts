// The eight bytes every PNG file starts with.
const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// The brands of a HEIF file (ISO's base media format) whose pictures are
// items, by the type they make it: an AV1 picture, a HEVC one (HEIC), or
// any (its structural brands), a sequence of them included. A file of none
// of them (an MP4 or QuickTime video, in the same container) is no picture.
const HEIF_TYPES: readonly (readonly [type: string, brands: readonly string[]])[] = [
  ['image/avif', ['avif', 'avis']],
  ['image/heic', ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs']],
  ['image/heif', ['mif1', 'mif2', 'msf1']],
];
// How many of a file's first bytes tell what picture it is: a HEIF file's
// brands come after its file type box's size and type, at most a few dozen.
const SIGNATURE_BYTES = 256;

/**
 * The type a picture is by its bytes (a file's first ones), its
 * container's signature, whatever the file's type or name say: a JPEG, a
 * PNG, a GIF, a WebP, a TIFF or BigTIFF (a camera's DNG too), a BMP, an
 * ICO, a HEIF picture by its brands (HEIC, HEIF, AVIF), a JPEG XL or a
 * JPEG 2000. '' for anything else: a video (an MP4 or a QuickTime movie,
 * though its container is a HEIF picture's), a document, an SVG (text).
 *
 * What tells a picture put in as a file from any other file, so that it
 * goes without where it was taken whatever type it came with, or none.
 */
export function pictureType(bytes: Uint8Array): string {
  const text = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
  const starts = (signature: readonly number[], at = 0) => signature.every((byte, index) => bytes[at + index] === byte);
  if (starts([0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (starts(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a') {
    return 'image/gif';
  }
  if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
    return 'image/webp';
  }
  if (['II*\0', 'MM\0*', 'II+\0', 'MM\0+'].includes(text(0, 4))) {
    return 'image/tiff';
  }
  // Its signature, the file's size, then four reserved bytes, zeros.
  if (text(0, 2) === 'BM' && bytes.length >= 26 && starts([0, 0, 0, 0], 6)) {
    return 'image/bmp';
  }
  // Reserved, an icon's type (1), and how many pictures it holds: one at least.
  if (starts([0, 0, 1, 0]) && ((bytes[4] ?? 0) | (bytes[5] ?? 0)) !== 0) {
    return 'image/x-icon';
  }
  // A bare codestream, or the container's signature box.
  if (starts([0xff, 0x0a]) || (starts([0, 0, 0, 12]) && text(4, 4) === 'JXL ')) {
    return 'image/jxl';
  }
  if (starts([0, 0, 0, 12]) && text(4, 4) === 'jP  ') {
    return 'image/jp2';
  }
  if (text(4, 4) === 'ftyp') {
    // Its major brand, then, after its minor version, each it is compatible with, in what was read of it.
    const end = Math.min(bytes.length, new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(0));
    const brands = [text(8, 4)];
    for (let at = 16; at + 4 <= end; at += 4) {
      brands.push(text(at, 4));
    }

    return HEIF_TYPES.find(([, known]) => brands.some((brand) => known.includes(brand)))?.[0] ?? '';
  }

  return '';
}

/** What `mediaTypeOf` calls a movie of ISO's base media format, or QuickTime's: one movieWithoutLocation reads. */
export const MOVIE_TYPE = 'video/mp4';

/**
 * Whether a file's first bytes, which are no picture's (pictureType), start
 * a movie in ISO's base media format (MP4, 3GP) or in QuickTime's, which it
 * came from: by its file type box, unless its brand is one of sound alone
 * (an M4A), or, as an old QuickTime movie starts, by a box of its own kind.
 */
function startsMovie(bytes: Uint8Array): boolean {
  const text = (start: number) => String.fromCharCode(...bytes.subarray(start, start + 4));

  return text(4) === 'ftyp'
    ? !/^(?:M4[ABP]|F4[AB]) $/u.test(text(8))
    : ['moov', 'mdat', 'wide', 'pnot'].includes(text(4));
}

/**
 * The type `file` is by its first bytes: a picture's (pictureType), or
 * MOVIE_TYPE for a movie (startsMovie). '' for anything else, or a file that
 * cannot be read. Never rejects.
 */
export async function mediaTypeOf(file: File): Promise<string> {
  try {
    const bytes = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());

    return pictureType(bytes) || (startsMovie(bytes) ? MOVIE_TYPE : '');
  } catch {
    return '';
  }
}
