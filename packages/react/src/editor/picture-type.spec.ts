import {
  ascii,
  bigTiff,
  box,
  gpsExif,
  heic,
  jpeg,
  jxl,
  plainPicture,
  png,
  tiffPicture,
  webp,
} from '@testing/picture-metadata';

import { mediaTypeOf, MOVIE_TYPE, pictureType } from './picture-type.js';

/** The file type box of an ISO base media file: its major brand, a minor version, then the brands it is compatible with. */
const ftyp = (major: string, ...compatible: string[]): number[] =>
  box('ftyp', [...ascii(major), 0, 0, 0, 0, ...compatible.flatMap(ascii)]);

/** `bytes`, as the type a picture of them is. */
const typeOf = (bytes: ArrayLike<number>): string => pictureType(Uint8Array.from(bytes));

describe('pictureType', () => {
  it('tells each picture by its signature, whatever it is named or typed', () => {
    expect(
      [
        jpeg([], { entropy: 64 }),
        png([]),
        [...ascii('GIF87a'), 1, 0, 1, 0],
        [...ascii('GIF89a'), 1, 0, 1, 0],
        webp([]),
        tiffPicture('II'),
        tiffPicture('MM'),
        bigTiff('II'),
        bigTiff('MM'),
        // A BMP: its signature, its size, four reserved bytes, where its pixels start, then its header.
        [...ascii('BM'), 0x46, 0, 0, 0, 0, 0, 0, 0, 0x36, 0, 0, 0, 0x28, ...new Array<number>(60).fill(0)],
        // An ICO: reserved, an icon (1), one picture.
        [0, 0, 1, 0, 1, 0, 16, 16, ...new Array<number>(16).fill(0)],
        // A JPEG XL picture: in its container, and its bare codestream.
        jxl(gpsExif('II')),
        [0xff, 0x0a, 0xfa, 0x1f],
        // A JPEG 2000 picture: its signature box.
        [...box('jP  ', [0x0d, 0x0a, 0x87, 0x0a]), ...ftyp('jp2 ', 'jp2 ')],
      ].map(typeOf),
    ).toEqual([
      'image/jpeg',
      'image/png',
      'image/gif',
      'image/gif',
      'image/webp',
      'image/tiff',
      'image/tiff',
      'image/tiff',
      'image/tiff',
      'image/bmp',
      'image/x-icon',
      'image/jxl',
      'image/jxl',
      'image/jp2',
    ]);
  });

  it('tells a HEIF picture by its brands, the major one or any it is compatible with', () => {
    expect(
      [
        heic(gpsExif('MM')),
        ftyp('heix', 'mif1', 'heix'),
        ftyp('mif1', 'mif1', 'heic'),
        ftyp('mif1', 'mif1', 'miaf'),
        ftyp('msf1', 'msf1', 'iso8'),
        ftyp('avif', 'mif1', 'avif', 'miaf'),
        ftyp('avis', 'avis', 'msf1', 'iso8'),
        // A brand it is compatible with, after others.
        ftyp('isom', 'iso8', 'mif1'),
      ].map(typeOf),
    ).toEqual([
      'image/heic',
      'image/heic',
      'image/heic',
      'image/heif',
      'image/heif',
      'image/avif',
      'image/avif',
      'image/heif',
    ]);
  });

  it('takes no video, in the same container, nor any other file, for a picture', () => {
    expect(
      [
        // An MP4 and a QuickTime movie: ISO's base media format too, with no picture's brand.
        [...ftyp('isom', 'isom', 'iso2', 'avc1', 'mp41'), ...box('moov', [])],
        [...ftyp('qt  ', 'qt  '), ...box('moov', [])],
        // A camera's raw file in a format of its own, in that container.
        ftyp('crx ', 'crx ', 'isom'),
        [...ascii('%PDF-1.7\n'), ...new Array<number>(64).fill(0x20)],
        ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        plainPicture('application/zip', 64),
        // A BMP's signature with no reserved zeros after it: text that starts so.
        ascii('BMW drove by at noon.'),
        // An ICO's header that holds no picture.
        [0, 0, 1, 0, 0, 0, ...new Array<number>(16).fill(0)],
        // A picture's brand where no brand is: as the minor version, and in the box after the brands.
        box('ftyp', ascii('isomavif')),
        [...ftyp('isom', 'isom', 'mp41'), ...box('free', ascii('heic'))],
        // Too short to be anything.
        [0xff, 0xd8],
        [],
      ].map(typeOf),
    ).toEqual(['', '', '', '', '', '', '', '', '', '', '', '']);
  });

  it('tells a movie from a picture in the same container, and from sound alone', async () => {
    const type = (bytes: ArrayLike<number>) => mediaTypeOf(new File([Uint8Array.from(bytes)], 'x', { type: '' }));

    for (const movie of [
      ftyp('isom', 'isom', 'iso2', 'avc1', 'mp41'),
      ftyp('qt  ', 'qt  '),
      ftyp('3gp4', 'isom', '3gp4'),
      ftyp('MSNV', 'MSNV', 'mp42'),
      // An old QuickTime movie, with no file type: it starts with its samples, or its index.
      [...box('wide', []), ...box('mdat', [1, 2, 3])],
      box('moov', [1, 2, 3]),
    ]) {
      expect(await type(movie)).toBe(MOVIE_TYPE);
    }
    for (const other of [
      ftyp('M4A ', 'M4A ', 'mp42'),
      box('free', []),
      [0x1a, 0x45, 0xdf, 0xa3],
      ascii('a moov'),
      [],
    ]) {
      expect(await type(other)).toBe('');
    }
    expect(await type(heic(gpsExif('II')))).toBe('image/heic');
  });

  it('reads only the first bytes of a file, and gives nothing for one that cannot be read', async () => {
    const photo = new File([Uint8Array.from(jpeg([], { entropy: 300 * 1024 }))], 'scan', { type: '' });
    const slice = vi.spyOn(Blob.prototype, 'slice');

    expect(await mediaTypeOf(photo)).toBe('image/jpeg');
    expect(slice.mock.calls).toEqual([[0, 256]]);

    const unreadable = new File([Uint8Array.from(jpeg([]))], 'gone.jpg', { type: 'image/jpeg' });
    vi.spyOn(unreadable, 'slice').mockImplementation(() => {
      throw new DOMException('The file could not be read.', 'NotReadableError');
    });
    expect(await mediaTypeOf(unreadable)).toBe('');
    vi.restoreAllMocks();
  });
});
