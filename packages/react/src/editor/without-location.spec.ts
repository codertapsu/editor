/**
 * @vitest-environment node
 */
import {
  ascii,
  bigTiff,
  box,
  bytesOf,
  chunk,
  type Directory,
  exifAt,
  exifSegment,
  gpsExif,
  gpsInExifDirectory,
  heic,
  indexOf,
  jpeg,
  jxl,
  locationIn,
  MPF_SEGMENT,
  nextDirectory,
  PHOTOSHOP,
  PLACE,
  plainPicture,
  png,
  pngChecksumsHold,
  pngChunks,
  rawProfile,
  riffChunk,
  segment,
  shortField,
  textChunk,
  tiff,
  tiffPicture,
  webp,
  webpChunks,
  XMP_CHUNK,
  XMP_PACKET,
  xmpPacket,
  xmpSegment,
} from '@testing/picture-metadata';

import { withoutLocation } from './without-location.js';

const KB = 1024;

/** `bytes` with `values` in place of as many bytes from `at`: a size made wrong. */
const patched = (bytes: readonly number[], at: number, values: readonly number[]): number[] => [
  ...bytes.slice(0, at),
  ...values,
  ...bytes.slice(at + values.length),
];

/** A picture of `bytes`, as a phone or a file manager hands one over. */
const picture = (name: string, type: string, bytes: readonly number[]): File =>
  new File([Uint8Array.from(bytes)], name, { type, lastModified: 1_700_000_000_000 });

/** The tags of each directory of the TIFF structure at `start` in `bytes`, along its chain. */
function directories(bytes: Uint8Array, start: number): number[][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start);
  const little = view.getUint16(0) === 0x4949;
  const found: number[][] = [];
  for (let at = view.getUint32(4, little); at !== 0;) {
    const count = view.getUint16(at, little);
    found.push(Array.from({ length: count }, (_, index) => view.getUint16(at + 2 + index * 12, little)));
    at = view.getUint32(at + 2 + count * 12, little);
  }

  return found;
}

/**
 * Where the GPS directory of the TIFF structure at `start` in `bytes` is,
 * from its count to its next directory's offset, as IFD0's GPS entry
 * (0x8825) points to it; null for none.
 */
function gpsDirectory(bytes: Uint8Array, start: number): [from: number, to: number] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start);
  const little = view.getUint16(0) === 0x4949;
  const ifd0 = view.getUint32(4, little);
  for (let index = 0; index < view.getUint16(ifd0, little); index += 1) {
    const entry = ifd0 + 2 + index * 12;
    if (view.getUint16(entry, little) === 0x8825) {
      const at = view.getUint32(entry + 8, little);

      return [start + at, start + at + 2 + view.getUint16(at, little) * 12 + 4];
    }
  }

  return null;
}

/** `exif`, a TIFF structure, with the value of its GPS directory's entry for `tag` said to be at `offset`. */
function gpsValueAt(exif: readonly number[], tag: number, offset: number): number[] {
  const bytes = Uint8Array.from(exif);
  const view = new DataView(bytes.buffer);
  const little = view.getUint16(0) === 0x4949;
  const [gps = 0] = gpsDirectory(bytes, 0) ?? [];
  for (let index = 0; index < view.getUint16(gps, little); index += 1) {
    const entry = gps + 2 + index * 12;
    if (view.getUint16(entry, little) === tag) {
      view.setUint32(entry + 8, offset, little);
    }
  }

  return Array.from(bytes);
}

/** `exif`, a TIFF structure, whose first directory says the next is itself: a chain that loops. */
function looping(exif: readonly number[]): number[] {
  const bytes = Uint8Array.from(exif);
  const view = new DataView(bytes.buffer);
  const little = view.getUint16(0) === 0x4949;
  const ifd0 = view.getUint32(4, little);
  view.setUint32(ifd0 + 2 + view.getUint16(ifd0, little) * 12, ifd0, little);

  return Array.from(bytes);
}

/**
 * How long `withoutLocation` took over `file`, in milliseconds, and what it
 * made of it. The bounds the specs set on it are far above what it takes
 * (a few milliseconds), so that a busy machine passes them, and far below
 * what the reads would take without their limits.
 */
async function timed(file: File): Promise<[ms: number, out: File | null]> {
  const start = performance.now();
  const out = await withoutLocation(file);

  return [performance.now() - start, out];
}

/** A latitude as a binary number, as a camera's record of its own may keep it: no look through a file's bytes could tell it from any other. */
const LATITUDE_DOUBLE = Array.from(new Uint8Array(Float64Array.of(10.7769).buffer));

/** `value` in four bytes, the high byte first. */
const highFirst4 = (value: number): number[] => [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff);

/** A WebP's RIFF header, its size (`size`, the low byte first) and its form, "WEBP". */
const lowFirstRiff = (size: number): number[] => [...ascii('RIFF'), ...highFirst4(size).reverse(), ...ascii('WEBP')];

/** Writes `value` in `size` bytes at `at`, the low byte first. */
function lowFirst(bytes: Uint8Array, at: number, value: number, size: number): void {
  for (let index = 0; index < size; index += 1) {
    bytes[at + index] = (value >>> (8 * index)) & 0xff;
  }
}

/** The picture `withoutLocation` made of `file`, which it must have made: its bytes. */
async function cleaned(file: File): Promise<Uint8Array> {
  const out = await withoutLocation(file);
  expect(out, file.name).not.toBeNull();
  expect(out, file.name).not.toBe(file);
  expect([out!.name, out!.type, out!.lastModified]).toEqual([file.name, file.type, file.lastModified]);

  return bytesOf(out!);
}

describe('withoutLocation', () => {
  it('takes where a small JPEG was taken out of its Exif, in either byte order, its Orientation kept', async () => {
    for (const order of ['II', 'MM'] as const) {
      const photo = picture(`nhỏ-${order}.jpg`, 'image/jpeg', jpeg([exifSegment(gpsExif(order))]));
      const original = await bytesOf(photo);
      expect(locationIn(original)).toEqual(
        expect.arrayContaining([`the latitude (${order})`, `the longitude (${order})`, 'the map datum']),
      );
      const [from, to] = gpsDirectory(original, exifAt(original)) ?? [0, 0];
      expect(to - from).toBeGreaterThan(6);

      const bytes = await cleaned(photo);

      expect(locationIn(bytes)).toEqual([]);
      // In place: nothing moved but the directory's own entries, and its Orientation is still there.
      expect(bytes.length).toBe(photo.size);
      expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);
      expect(directories(bytes, exifAt(bytes))).toEqual([[0x010f, 0x0112]]);
      expect(indexOf(bytes, ascii('Camera\0'))).toBeGreaterThan(0);
      // The GPS directory itself, its hemispheres ("N", "E") and its version with it: zeros.
      expect(Array.from(bytes.subarray(from, to)).every((byte) => byte === 0)).toBe(true);
    }
  });

  it("keeps the thumbnail's directory after the first, whose offset moved up with the entries", async () => {
    const photo = picture('ảnh.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('II', { thumbnail: true }))]));

    const bytes = await cleaned(photo);
    const start = exifAt(bytes);

    expect(directories(bytes, start)).toEqual([
      [0x010f, 0x0112],
      [0x0103, 0x0201, 0x0202],
    ]);
    // The 12 bytes the GPS pointer's entry left at the end of IFD0, after the next directory's offset: zero.
    const view = new DataView(bytes.buffer, start);
    const ifd0 = view.getUint32(4, true);
    expect(Array.from(bytes.subarray(start + ifd0 + 2 + 2 * 12 + 4, start + ifd0 + 2 + 3 * 12 + 4))).toEqual(
      new Array<number>(12).fill(0),
    );
    expect(locationIn(bytes)).toEqual([]);
  });

  it('takes it out of a JPEG over 100 KB, with its XMP, its Photoshop resources and its index of more pictures, and ends it at its first picture', async () => {
    const second = jpeg([exifSegment(gpsExif('MM'))]);
    // A motion photo's video, after the pictures.
    const video = [...box('ftyp', ascii('mp42isom')), ...box('mdat', new Array<number>(256).fill(7))];
    // The rest of an XMP packet too large for one segment: its GUID, its full length and this part's offset.
    const extension = segment(0xe1, [
      ...ascii('http://ns.adobe.com/xmp/extension/\0'),
      ...ascii('0123456789ABCDEF0123456789ABCDEF'),
      ...[0, 0, 1, 0, 0, 0, 0, 0],
      ...XMP_PACKET,
    ]);
    const first = jpeg(
      [exifSegment(gpsExif('II', { thumbnail: true })), xmpSegment(), extension, segment(0xed, PHOTOSHOP), MPF_SEGMENT],
      { entropy: 300 * KB },
    );
    const photo = picture('lớn.jpg', 'image/jpeg', [...first, ...second, ...video]);
    expect(photo.size).toBeGreaterThan(300 * KB);
    expect(locationIn(await bytesOf(photo))).toEqual(
      expect.arrayContaining([
        'the latitude (II)',
        'the latitude (MM)',
        'exif:GPS',
        'Photoshop 3.0',
        "the place's name",
      ]),
    );

    const bytes = await cleaned(photo);

    expect(locationIn(bytes)).toEqual([]);
    expect(indexOf(bytes, ascii('MPF\0'))).toBe(-1);
    expect(indexOf(bytes, ascii('mp42'))).toBe(-1);
    // The first picture, its Exif cleaned in place, without the four segments, and nothing after its end.
    const dropped = xmpSegment().length + extension.length + segment(0xed, PHOTOSHOP).length + MPF_SEGMENT.length;
    expect(bytes.length).toBe(first.length - dropped);
    expect(Array.from(bytes.subarray(-2))).toEqual([0xff, 0xd9]);
    expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);
  });

  it('takes out where a JPEG was taken when only the picture after its first says so', async () => {
    const photo = picture(
      'hai.jpg',
      'image/jpeg',
      jpeg([exifSegment(gpsExif('II', { gps: false })), MPF_SEGMENT], { after: jpeg([exifSegment(gpsExif('MM'))]) }),
    );
    expect(locationIn(await bytesOf(photo))).toEqual(expect.arrayContaining(['the latitude (MM)']));

    const bytes = await cleaned(photo);

    expect(locationIn(bytes)).toEqual([]);
    expect(Array.from(bytes)).toEqual(jpeg([exifSegment(gpsExif('II', { gps: false }))]));
  });

  it("finds a JPEG's end through its scans, their stuffed bytes and restart markers, baseline or progressive", async () => {
    for (const progressive of [false, true]) {
      const alone = jpeg([exifSegment(gpsExif('MM', { gps: false }))], { progressive });
      const photo = picture('quét.jpg', 'image/jpeg', [...alone, ...jpeg([exifSegment(gpsExif('II'))])]);

      expect(Array.from(await cleaned(photo)), String(progressive)).toEqual(alone);
    }
  });

  it("keeps only a JPEG's application segments that show it, whatever the others hold: JFIF's, an ICC profile, Adobe's", async () => {
    // What shows it, kept as it is: an ICC profile in two parts, and Adobe's colour transform (YCCK).
    const profile = [1, 2].map((part) =>
      segment(0xe2, [...ascii('ICC_PROFILE\0'), part, 2, ...new Array<number>(32).fill(part)]),
    );
    const adobe = segment(0xee, [...ascii('Adobe'), 0, 100, 0, 0, 0, 0, 2]);
    // What does not, whatever it holds, under the markers of those too: a JFIF thumbnail, a thermal
    // camera's GPS record, FlashPix data, a program's places (APP9), and another APP14.
    const dropped = [
      segment(0xe0, [...ascii('JFXX\0'), 0x10, ...LATITUDE_DOUBLE]),
      segment(0xe1, [...ascii('FLIR\0'), 1, 2, ...LATITUDE_DOUBLE]),
      segment(0xe2, [...ascii('FPXR\0'), 0, 1, ...LATITUDE_DOUBLE]),
      segment(0xe9, [...ascii('Media Jukebox\0'), ...ascii(`<Places>${PLACE}</Places>`)]),
      segment(0xee, [...ascii('Other'), ...LATITUDE_DOUBLE]),
    ];
    const exif = exifSegment(gpsExif('II'));
    const photo = picture(
      'nhiệt.jpg',
      'image/jpeg',
      jpeg([exif, ...dropped.slice(0, 2), ...profile, ...dropped.slice(2), adobe]),
    );

    const bytes = await cleaned(photo);

    expect(locationIn(bytes)).toEqual([]);
    expect(indexOf(bytes, LATITUDE_DOUBLE)).toBe(-1);
    // Its JFIF header, its Exif (cleaned as it is alone), its profile and Adobe's, as they were, in their order.
    const kept = await cleaned(picture('nhiệt.jpg', 'image/jpeg', jpeg([exif, ...profile, adobe])));
    expect(Array.from(bytes)).toEqual(Array.from(kept));
    // Which holds them as they came: each part of the profile, then Adobe's, whole and in their order.
    const places = [...profile, adobe].map((one) => indexOf(bytes, one));
    expect(Math.min(...places)).toBeGreaterThan(0);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("takes it out of a PNG's eXIf, and drops its XMP and its raw profiles, each checksum right", async () => {
    const shot = picture(
      'màn-hình.png',
      'image/png',
      png([
        chunk('eXIf', gpsExif('MM')),
        textChunk('Comment', 'Made on this page.'),
        XMP_CHUNK,
        textChunk('Raw profile type exif', rawProfile('exif', [...ascii('Exif\0\0'), ...gpsExif('II')])),
        chunk('zTXt', [...ascii('Raw profile type iptc'), 0, 0, 0x78, 0x9c, 3, 0]),
        chunk('iTXt', [...ascii('Raw profile type xmp'), 0, 0, 0, 0, 0, ...ascii(rawProfile('xmp', XMP_PACKET))]),
      ]),
    );
    expect(locationIn(await bytesOf(shot))).toEqual(
      expect.arrayContaining(['the latitude (MM)', 'the latitude in hex (II)', 'exif:GPS', 'a raw profile']),
    );

    const bytes = await cleaned(shot);

    expect(locationIn(bytes)).toEqual([]);
    expect(pngChecksumsHold(bytes)).toBe(true);
    expect(pngChunks(bytes)).toEqual(['IHDR', 'eXIf', 'tEXt', 'IDAT', 'IEND']);
    expect(shortField(bytes, indexOf(bytes, ascii('eXIf')) + 4, 0x0112)).toBe(6);
  });

  it('takes it out of an eXIf chunk with the Exif header some writers put first, and cuts what follows the end', async () => {
    const shot = picture('ảnh.png', 'image/png', [
      ...png([chunk('eXIf', [...ascii('Exif\0\0'), ...gpsExif('II')])]),
      ...ascii('after the end'),
    ]);

    const bytes = await cleaned(shot);

    expect(locationIn(bytes)).toEqual([]);
    expect(pngChecksumsHold(bytes)).toBe(true);
    expect(pngChunks(bytes).at(-1)).toBe('IEND');
    expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);

    // Cut too where nothing else had to go: what follows its end could hold anything.
    const plain = png([textChunk('Comment', 'Made on this page.')]);
    expect(Array.from(await cleaned(picture('sau.png', 'image/png', [...plain, ...XMP_PACKET])))).toEqual(plain);
  });

  it("takes it out of a WebP's EXIF chunk and drops its XMP chunk with its flag, its RIFF size right", async () => {
    // Each with its extended header's flags: Exif (0x08), XMP (0x04); and those it should have once cleaned.
    const cases: [name: string, chunks: number[][], flags: number, kept: string[], flagsLeft: number][] = [
      ['exif.webp', [riffChunk('EXIF', gpsExif('II'))], 0x08, ['VP8X', 'VP8 ', 'EXIF'], 0x08],
      ['xmp.webp', [riffChunk('XMP ', XMP_PACKET)], 0x04, ['VP8X', 'VP8 '], 0],
      [
        'cả-hai.webp',
        [riffChunk('EXIF', [...ascii('Exif\0\0'), ...gpsExif('MM')]), riffChunk('XMP ', XMP_PACKET)],
        0x0c,
        ['VP8X', 'VP8 ', 'EXIF'],
        0x08,
      ],
    ];
    for (const [name, chunks, flags, kept, flagsLeft] of cases) {
      const image = picture(name, 'image/webp', webp(chunks, { flags }));
      expect(locationIn(await bytesOf(image)).length, name).toBeGreaterThan(0);

      const bytes = await cleaned(image);

      expect(locationIn(bytes), name).toEqual([]);
      const { riff, chunks: left } = webpChunks(bytes);
      expect(riff, name).toBe(bytes.length - 8);
      expect(
        left.map(([chunkName]) => chunkName),
        name,
      ).toEqual(kept);
      // Its flags: XMP gone, Exif kept.
      expect((bytes[20] ?? 0) & 0x0c, name).toBe(flagsLeft);
      if (kept.includes('EXIF')) {
        const start = indexOf(bytes, ascii('EXIF')) + 8;
        expect(shortField(bytes, bytes[start] === 0x45 ? start + 6 : start, 0x0112), name).toBe(6);
      }
    }
  });

  it("drops a WebP's every chunk but those that show it, and zeroes what an animation's frame holds besides its picture", async () => {
    // A still picture with its ICC profile (0x20) and its alpha (0x10), and a chunk of a name the format does not have.
    const still = picture(
      'ảnh.webp',
      'image/webp',
      webp(
        [
          riffChunk('ICCP', new Array<number>(16).fill(1)),
          riffChunk('ALPH', [0, 1, 2]),
          riffChunk('GPS ', LATITUDE_DOUBLE),
          riffChunk('EXIF', gpsExif('II')),
        ],
        { flags: 0x38 },
      ),
    );

    const bytes = await cleaned(still);

    expect(locationIn(bytes)).toEqual([]);
    expect(indexOf(bytes, LATITUDE_DOUBLE)).toBe(-1);
    const { riff, chunks } = webpChunks(bytes);
    expect(riff).toBe(bytes.length - 8);
    expect(chunks.map(([name]) => name)).toEqual(['VP8X', 'VP8 ', 'ICCP', 'ALPH', 'EXIF']);
    expect(bytes[20]).toBe(0x38);
    expect(indexOf(bytes, [...ascii('ICCP'), 16, 0, 0, 0, ...new Array<number>(16).fill(1)])).toBeGreaterThan(0);

    // An animation (0x02): a frame's header, then its chunks, one of them of a name a frame does not have.
    const frame = (chunks: readonly number[][]) =>
      riffChunk('ANMF', [...new Array<number>(16).fill(0), ...chunks.flat()]);
    const moving = webp(
      [
        riffChunk('ANIM', [0, 0, 0, 0, 0, 0]),
        frame([riffChunk('VP8 ', new Array<number>(10).fill(0x2a)), riffChunk('GPS ', LATITUDE_DOUBLE)]),
        frame([riffChunk('ALPH', [3]), riffChunk('VP8L', new Array<number>(9).fill(0x2f))]),
      ],
      { flags: 0x02 },
    );

    const frames = await cleaned(picture('động.webp', 'image/webp', moving));

    // In place, as the frames' sizes say where each chunk is: that chunk's data zeroed, and nothing else.
    const expected = Uint8Array.from(moving);
    expected.fill(0, indexOf(expected, LATITUDE_DOUBLE), indexOf(expected, LATITUDE_DOUBLE) + LATITUDE_DOUBLE.length);
    expect(Array.from(frames)).toEqual(Array.from(expected));
  });

  it("takes it out of a HEIC photo's Exif item and blanks its XMP, in its file or its item data, from a base offset, in one part or several", async () => {
    const exif = gpsExif('II', { thumbnail: true });
    const cases: [string, number[]][] = [
      ['IMG_0001.HEIC', heic(gpsExif('MM'))],
      // Cut just before its second directory, which a look through the file's bytes would misread.
      ['IMG_0002.HEIC', heic(exif, { split: 10 + nextDirectory(exif) - 4, base: true, xmpInIdat: true })],
      // Its Exif in the item data box, its XMP after it there.
      ['IMG_0003.HEIC', heic(gpsExif('II'), { method: 1, xmpInIdat: true })],
      // The boxes' older and wider versions: iloc 0 (no way to say how an item is stored), iinf 1, infe 3.
      ['IMG_0004.HEIC', heic(gpsExif('MM'), { boxes: { iloc: 0, iinf: 1, infe: 3 } })],
      // iloc 2, its offsets, lengths and base offsets in eight bytes, its extents numbered in four.
      [
        'IMG_0005.HEIC',
        heic(exif, {
          split: 10 + nextDirectory(exif) - 4,
          base: true,
          boxes: { iloc: 2, offset: 8, length: 8, base: 8, index: 4 },
        }),
      ],
      // Its XMP's content type with a parameter, its Exif properties prefixed `e`.
      ['IMG_0006.HEIC', heic(gpsExif('II'), { xmp: xmpPacket('e'), xmpType: 'application/rdf+xml; charset=utf-8' })],
    ];
    for (const [name, bytes] of cases) {
      // Some systems hand a HEIC photo over with no type at all.
      const photo = picture(name, '', bytes);
      expect(locationIn(await bytesOf(photo)).length, name).toBeGreaterThan(0);

      const out = await withoutLocation(photo);
      expect(out, name).not.toBeNull();
      const clean = await bytesOf(out!);

      expect([out!.name, out!.type], name).toEqual([name, 'image/heic']);
      expect(locationIn(clean), name).toEqual([]);
      // In place: the boxes say where everything is.
      expect(clean.length, name).toBe(bytes.length);
      expect(shortField(clean, exifAt(clean), 0x0112), name).toBe(6);
    }
  });

  it("blanks a HEIF picture's every box at its top level but its file type, metadata and media data, in place", async () => {
    // After the picture: a motion photo's video, which says where it was filmed (mpvd), a maker's data
    // (sefd), and free space with something left in it.
    const filmed = ascii('+10.7769+106.7009/');
    const after = [
      box('mpvd', [
        ...box('ftyp', ascii('mp42isom')),
        ...box('moov', box('udta', box('\u00a9xyz', [0, filmed.length, 0x15, 0xc7, ...filmed]))),
        ...box('mdat', new Array<number>(64).fill(7)),
      ]),
      box('sefd', [...ascii('MotionPhoto_Data'), ...LATITUDE_DOUBLE]),
      box('free', ascii(PLACE)),
    ];
    const avif = (bytes: number[]) => patched(patched(bytes, 8, ascii('avif')), 20, ascii('avif'));
    const cases: [name: string, type: string, picture: number[]][] = [
      ['IMG_0001.HEIC', 'image/heic', heic(gpsExif('MM'))],
      ['IMG_0002.AVIF', 'image/avif', avif(heic(gpsExif('II')))],
      // With nothing else to take out: no Exif, no XMP.
      ['IMG_0003.HEIC', 'image/heic', Array.from(plainPicture('image/heic', 64))],
    ];
    for (const [name, type, still] of cases) {
      const photo = picture(name, type, [...still, ...after.flat()]);

      const bytes = await cleaned(photo);

      expect(locationIn(bytes), name).toEqual([]);
      expect([indexOf(bytes, filmed), indexOf(bytes, LATITUDE_DOUBLE)], name).toEqual([-1, -1]);
      // In place, as the boxes say where everything is: each box after the picture free space of its size, of zeros.
      expect(bytes.length, name).toBe(photo.size);
      expect(Array.from(bytes.subarray(still.length)), name).toEqual(
        after.flatMap((one) => [...one.slice(0, 4), ...ascii('free'), ...new Array<number>(one.length - 8).fill(0)]),
      );
      if (name === 'IMG_0003.HEIC') {
        expect(Array.from(bytes.subarray(0, still.length)), name).toEqual(still);
      } else {
        expect(shortField(bytes, exifAt(bytes), 0x0112), name).toBe(6);
      }
    }

    // A box that holds nothing but zeros is made free space too: what its type said goes.
    const plain = Array.from(plainPicture('image/heic', 64));
    const blanked = await cleaned(
      picture('IMG_0004.HEIC', 'image/heic', [...plain, ...box('mpvd', new Array<number>(8).fill(0))]),
    );
    expect(Array.from(blanked.subarray(plain.length))).toEqual([
      0,
      0,
      0,
      16,
      ...ascii('free'),
      ...new Array<number>(8).fill(0),
    ]);
  });

  describe('of a GIF', () => {
    const blocks = (...data: readonly number[][]): number[] => [...data.flatMap((part) => [part.length, ...part]), 0];
    const extension = (label: number, ...data: readonly number[][]): number[] => [0x21, label, ...blocks(...data)];
    // Two by two pixels, and two colours.
    const START = [...ascii('GIF89a'), 2, 0, 2, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255];
    const PLAYS_ON = extension(0xff, ascii('NETSCAPE2.0'), [1, 0, 0]);
    const COLOURS = extension(0xff, ascii('ICCRGBG1012'), ascii('a profile'));
    const FOR = extension(0xf9, [0, 10, 0, 0]);
    const FRAME = [0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, ...blocks([0x4c, 0x01], [0x21, 0xff, 0x3b])];
    /** One with colours of its own: four of them. */
    const OWN = [0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0x81, ...new Array<number>(12).fill(9), 2, ...blocks([0x4c, 0x01])];
    const END = [0x3b];
    // As Adobe writes it: not in blocks, but before bytes that lead whoever reads it as blocks to its end.
    const XMP = [
      ...[0x21, 0xff, 11, ...ascii('XMP DataXMP'), ...XMP_PACKET, 1],
      ...Array.from({ length: 256 }, (_, index) => 255 - index),
      0,
    ];
    const gif = (...parts: readonly number[][]) => picture('động.gif', 'image/gif', parts.flat());

    it('takes its XMP, its comments and what follows its end, and keeps every frame, its times and how often it plays', async () => {
      const made = gif(
        ...[START, XMP, PLAYS_ON, COLOURS, extension(0xfe, ascii('Taken at 10.77, 106.70')), FOR, FRAME],
        ...[extension(0xff, ascii('SOMEPROG1.0'), ascii('106.70')), FOR, OWN, END, [...ascii('more'), ...XMP_PACKET]],
      );
      expect(locationIn(await bytesOf(made))).not.toEqual([]);
      const sent = await withoutLocation(made);

      expect([...(await bytesOf(sent!))]).toEqual([START, PLAYS_ON, COLOURS, FOR, FRAME, FOR, OWN, END].flat());
      expect([sent?.name, sent?.type]).toEqual(['động.gif', 'image/gif']);
    });

    it('leaves one with nothing to take out as it is: the same file', async () => {
      const made = gif(START, PLAYS_ON, FOR, FRAME, extension(0x01, new Array<number>(12).fill(1), ascii('Hi')), END);

      expect(await withoutLocation(made)).toBe(made);
    });

    it('keeps what there is of a frame cut off, and still takes the XMP before it', async () => {
      const cut = OWN.slice(0, -2);
      const sent = await withoutLocation(gif(START, XMP, FOR, FRAME, cut));

      expect([...(await bytesOf(sent!))]).toEqual([START, FOR, FRAME, cut].flat());
    });

    it('cannot read one with anything between its parts, or no more than its start', async () => {
      expect(await withoutLocation(gif(START, FRAME, [7, 7], XMP, END))).toBeNull();
      expect(await withoutLocation(picture('x.gif', 'image/gif', ascii('GIF89a')))).toBeNull();
    });
  });

  it('takes it out of a TIFF picture, its XMP with it, its Orientation kept', async () => {
    for (const order of ['II', 'MM'] as const) {
      const scan = picture(`quét-${order}.tif`, 'image/tiff', tiffPicture(order));

      const bytes = await cleaned(scan);

      expect(locationIn(bytes)).toEqual([]);
      expect(directories(bytes, 0)).toEqual([[0x0100, 0x0101, 0x0112]]);
      expect(shortField(bytes, 0, 0x0112)).toBe(6);
    }
  });

  it('leaves a picture with nothing to take out as it is: the same file', async () => {
    const pictures = [
      picture('trống.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('II', { gps: false }))])),
      picture('trống.png', 'image/png', png([textChunk('Comment', 'Made on this page.')])),
      picture('trống.webp', 'image/webp', webp([riffChunk('EXIF', gpsExif('MM', { gps: false }))], { flags: 0x08 })),
      picture('trống.tif', 'image/tiff', tiff('II', { fields: [[0x0112, 3, [6]]] })),
      // What the other specs send where what a picture holds does not matter, of each size they take.
      ...['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif', 'image/tiff'].flatMap((type) =>
        [16, 2 * KB + 1].map((size) => new File([plainPicture(type, size)], `trơn-${size}.${type.slice(6)}`, { type })),
      ),
    ];
    for (const one of pictures) {
      expect(await withoutLocation(one), one.name).toBe(one);
    }
  });

  it('gives back a picture it cleaned as it is: what it dropped is gone, what it blanked is blank', async () => {
    const pictures = [
      picture('lại.jpg', 'image/jpeg', jpeg([segment(0xe9, [...ascii('Media Jukebox\0'), ...ascii(PLACE)])])),
      picture(
        'lại.webp',
        'image/webp',
        webp(
          [
            riffChunk('ANIM', [0, 0, 0, 0, 0, 0]),
            riffChunk('ANMF', [...new Array<number>(16).fill(0), ...riffChunk('GPS ', LATITUDE_DOUBLE)]),
          ],
          { flags: 0x02 },
        ),
      ),
      picture('lại.heic', 'image/heic', [...plainPicture('image/heic', 64), ...box('mpvd', LATITUDE_DOUBLE)]),
    ];
    for (const one of pictures) {
      const once = new File([Uint8Array.from(await cleaned(one))], one.name, { type: one.type });

      expect(await withoutLocation(once), one.name).toBe(once);
    }
  });

  it("takes XMP out whatever prefix it gives Exif's properties, and fails closed on it where no read looks", async () => {
    // A JPEG's APP1 with the short header a few writers use: it goes as XMP does.
    const short = segment(0xe1, [...ascii('XMP\0'), ...xmpPacket('e')]);
    const photo = picture('ngắn.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('II')), short]));
    expect(locationIn(await bytesOf(photo))).toEqual(expect.arrayContaining(["XMP's latitude, whatever its prefix"]));

    const bytes = await cleaned(photo);

    expect(locationIn(bytes)).toEqual([]);
    expect(bytes.length).toBe(photo.size - short.length);

    // Where no read looks (a comment), each namespace that may hold where it was taken, whatever its prefix.
    const fragments = [
      xmpPacket('e'),
      ascii('<x:xmpmeta xmlns:x="adobe:ns:meta/"/>'),
      ascii('xmlns:e="http://ns.adobe.com/exif/1.0/" e:GPSLatitude="11,22N"'),
      ascii('xmlns:p="http://ns.adobe.com/photoshop/1.0/" p:City="Nowhere Hamlet"'),
      ascii('xmlns:i="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" i:Location="Nowhere Hamlet"'),
      ascii('xmlns:i="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" i:LocationCreated="Nowhere Hamlet"'),
      // And each mark of XMP or Photoshop's resources on its own: the namespace, the header of a
      // packet's rest, PNG's keyword, and Photoshop's, after something that starts as it does.
      ascii('xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Nowhere"'),
      ascii('http://ns.adobe.com/xmp/extension/\0'),
      ascii('XML:com.adobe.xmp\0'),
      ascii('Photoshop Photoshop 3.0\0'),
    ];
    for (const [index, fragment] of fragments.entries()) {
      const commented = picture(`chú-thích-${index}.jpg`, 'image/jpeg', jpeg([segment(0xfe, fragment)]));
      await expect(withoutLocation(commented), commented.name).resolves.toBeNull();
    }
  });

  it('fails closed on a container it does not read, or cannot, whatever its bytes show, and never throws', async () => {
    const exif = gpsExif('MM');
    // Its first directory said to be far outside it.
    const outside = tiff('MM', { fields: [[0x0112, 3, [6]]] });
    outside.splice(4, 4, 0x7f, 0, 0, 0);
    const unreadable = [
      picture('ngoài.jpg', 'image/jpeg', jpeg([segment(0xe1, [...ascii('Exif\0\0'), ...outside])])),
      // Cut inside its Exif.
      picture('cụt.jpg', 'image/jpeg', jpeg([exifSegment(exif)]).slice(0, 60)),
      // A chunk longer than the file.
      picture('cụt.png', 'image/png', png([chunk('eXIf', exif)]).slice(0, 120)),
      // A RIFF larger than the file, and one too small to hold a chunk.
      picture('dài.webp', 'image/webp', patched(webp([riffChunk('EXIF', exif)]), 4, [0xff, 0xff, 0, 0])),
      picture('ngắn.webp', 'image/webp', patched(webp([riffChunk('EXIF', exif)]), 4, [4, 0, 0, 0])),
      // Cut inside its last chunk, its RIFF and that chunk still saying the whole: nothing to pad out with zeros.
      picture(
        'cụt.webp',
        'image/webp',
        webp([riffChunk('EXIF', exif), riffChunk('ICCP', new Array<number>(64).fill(1))]).slice(0, -32),
      ),
      // An animation's frame too short for its header, and one whose chunk is longer than the frame.
      picture('khung-ngắn.webp', 'image/webp', webp([riffChunk('ANMF', [1, 2, 3, 4])], { flags: 0x02 })),
      picture(
        'khung-dài.webp',
        'image/webp',
        webp([riffChunk('ANMF', [...new Array<number>(16).fill(0), ...ascii('VP8 '), 0xff, 0, 0, 0, 1, 2])], {
          flags: 0x02,
        }),
      ),
      // Its Exif item stored in a way the editor does not read (an offset into another item), where
      // the item data box holds it as if it said so.
      picture('lạ.heic', 'image/heic', heic(exif, { method: 2 })),
      // A container the editor does not read at all, with XMP, an Exif header, Photoshop's resources, a raw profile.
      picture('lạ.avif', 'image/avif', [...ascii('????'), ...ascii('Exif\0\0'), ...exif]),
      picture('lạ.jxl', 'image/jxl', [0, 0, 0, 12, ...ascii('JXL '), ...PHOTOSHOP]),
      picture('lạ.jp2', 'image/jp2', [...ascii('????'), ...ascii('Exif\0\0'), ...gpsExif('II', { gps: false })]),
      // A BMP and an ICO, whose formats hold no metadata, with some all the same.
      picture('lạ.bmp', 'image/bmp', [...ascii('BM'), ...XMP_PACKET]),
      picture('lạ.ico', 'image/x-icon', [0, 0, 1, 0, ...ascii('Raw profile type exif')]),
      // Showing nothing of where it was taken in its bytes: a JPEG XL's Exif compressed, a BigTIFF's GPS directory.
      picture('nén.jxl', 'image/jxl', jxl(exif)),
      ...(['II', 'MM'] as const).map((order) => picture(`lớn-${order}.tif`, 'image/tiff', bigTiff(order))),
      // Not as their formats have them, with nothing of the kind showing.
      picture('cụt-trống.jpg', 'image/jpeg', jpeg([]).slice(0, 40)),
      picture('lạ.jpg', 'image/jpeg', [0xff, 0xd8, 0x12, 0x34, ...new Array<number>(64).fill(0)]),
      picture('cụt-trống.png', 'image/png', png([]).slice(0, 60)),
      picture('rỗng.png', 'image/png', []),
      picture('trống.webp', 'image/webp', patched(webp([]), 4, [0, 0, 0, 0])),
      // A latitude said to be far outside the structure, or in the directory that points to the GPS one.
      ...(['II', 'MM'] as const).flatMap((order) => [
        picture(`xa-${order}.jpg`, 'image/jpeg', jpeg([exifSegment(gpsValueAt(gpsExif(order), 0x0002, 0x7ff0))])),
        picture(`trong-${order}.jpg`, 'image/jpeg', jpeg([exifSegment(gpsValueAt(gpsExif(order), 0x0002, 8))])),
      ]),
      // A chain of directories that comes back to its first.
      picture('vòng.jpg', 'image/jpeg', jpeg([exifSegment(looping(gpsExif('MM')))])),
    ];
    for (const one of unreadable) {
      await expect(withoutLocation(one), one.name).resolves.toBeNull();
    }
  });

  it('fails closed on what may say where a picture was taken where the reads do not look: a comment, a thumbnail of its own, the Exif directory', async () => {
    const thumbnail = jpeg([exifSegment(gpsExif('MM'))], { entropy: 256 });
    const pictures = [
      picture('chú-thích.jpg', 'image/jpeg', jpeg([segment(0xfe, XMP_PACKET)])),
      picture('ảnh-nhỏ.jpg', 'image/jpeg', jpeg([exifSegment([...gpsExif('II', { gps: false }), ...thumbnail])])),
      picture('chú-thích.png', 'image/png', png([textChunk('Comment', 'exif:GPSLatitude="11,22N"')])),
      // Pointed to from the Exif directory, which the read does not walk, in either byte order.
      ...(['II', 'MM'] as const).map((order) =>
        picture(`exif-${order}.jpg`, 'image/jpeg', jpeg([exifSegment(gpsInExifDirectory(order))])),
      ),
      picture('exif.webp', 'image/webp', webp([riffChunk('EXIF', gpsInExifDirectory('II'))], { flags: 0x08 })),
      // A GPS directory's pointer of the type IFD, in either byte order, and a raw profile of a kind in capitals.
      picture('ifd-MM.jpg', 'image/jpeg', jpeg([segment(0xfe, [0x88, 0x25, 0, 13, 0, 0, 0, 1])])),
      picture('ifd-II.jpg', 'image/jpeg', jpeg([segment(0xfe, [0x25, 0x88, 13, 0, 1, 0, 0, 0])])),
      picture('hồ-sơ.jpg', 'image/jpeg', jpeg([segment(0xfe, ascii('Raw profile type APP1\0'))])),
    ];
    for (const one of pictures) {
      await expect(withoutLocation(one), one.name).resolves.toBeNull();
    }
  });

  it('lets a BMP or an ICO picture go as it is: their formats hold no metadata', async () => {
    const pictures = [
      picture('phẳng.bmp', 'image/bmp', [...ascii('BM'), ...new Array<number>(128).fill(9)]),
      // Told by its bytes, whatever its type says.
      picture('biểu-tượng', '', [0, 0, 1, 0, 1, 0, 16, 16, ...new Array<number>(64).fill(3)]),
    ];
    for (const one of pictures) {
      await expect(withoutLocation(one), one.name).resolves.toBe(one);
    }
  });

  it('fails closed on a chain of more directories than any picture has', async () => {
    let chain: Directory = { fields: [[0x0112, 3, [6]]] };
    for (let page = 0; page < 64; page += 1) {
      chain = { fields: [[0x0100, 3, [page + 1]]], next: chain };
    }
    const photo = picture('trang.jpg', 'image/jpeg', jpeg([exifSegment(tiff('II', chain))]));

    await expect(withoutLocation(photo)).resolves.toBeNull();
  });

  it('fails closed, and soon, on a HEIF picture whose items say more extents than any has', async () => {
    // 16000 items of 65535 extents each, of no byte each (every size 0), its Exif item the last: a
    // billion extents to walk before it.
    const items = 16000;
    const iloc = new Uint8Array(4 + 4 + items * 8);
    iloc.set([1, 0, 0, 0, 0, 0, items >> 8, items & 0xff]);
    for (let item = 0; item < items; item += 1) {
      iloc.set([(item + 1) >> 8, (item + 1) & 0xff, 0, 0, 0, 0, 0xff, 0xff], 8 + item * 8);
    }
    const infe = box('infe', [2, 0, 0, 0, items >> 8, items & 0xff, 0, 0, ...ascii('Exif'), 0]);
    const meta = box('meta', [
      0,
      0,
      0,
      0,
      ...box('iinf', [0, 0, 0, 0, 0, 1, ...infe]),
      ...box('iloc', Array.from(iloc)),
    ]);
    const photo = picture('nhiều.heic', 'image/heic', [...box('ftyp', ascii('heicmif1')), ...meta]);

    const [ms, out] = await timed(photo);

    expect(out).toBeNull();
    expect(ms).toBeLessThan(2000);
  });

  it('fails closed on a HEIF picture whose item location box says more items than it holds', async () => {
    // The items it holds, then one more read past its end, from the box after it.
    const photo = picture('thừa.heic', 'image/heic', heic(gpsExif('II'), { moreItems: 1, boxes: { iloc: 2 } }));

    await expect(withoutLocation(photo)).resolves.toBeNull();
    // As it should be, the same picture is read.
    expect(
      await withoutLocation(picture('đủ.heic', 'image/heic', heic(gpsExif('II'), { boxes: { iloc: 2 } }))),
    ).not.toBeNull();
  });

  it('fails closed, and soon, on a JPEG whose Exif headers send the reads through one large directory again and again', async () => {
    // 2000 Exif headers in a comment, each pointing to the one directory in the scan's data: 65000
    // entries, none of them a location's.
    const copies = 2000;
    const entries = 65000;
    const directory = new Uint8Array(2 + entries * 12 + 4);
    lowFirst(directory, 0, entries, 2);
    for (let entry = 0; entry < entries; entry += 1) {
      directory.set([0x00, 0x01, 3, 0, 1, 0, 0, 0, 1, 0, 0, 0], 2 + entry * 12);
    }
    const headers = new Uint8Array(copies * 14);
    const head = jpeg([segment(0xfe, Array.from(headers))], { entropy: 0 }).slice(0, -2 - 13);
    // Where the comment's data starts, and where the directory goes: right after the scan's header.
    const comment = indexOf(Uint8Array.from(head), [0xff, 0xfe]) + 4;
    const at = head.length;
    const bytes = new Uint8Array(at + directory.length + 2);
    bytes.set(head);
    bytes.set(directory, at);
    bytes.set([0xff, 0xd9], at + directory.length);
    for (let copy = 0; copy < copies; copy += 1) {
      const header = comment + copy * 14;
      bytes.set([...ascii('Exif\0\0'), 0x49, 0x49, 42, 0], header);
      lowFirst(bytes, header + 10, at - (header + 6), 4);
    }
    const photo = new File([bytes], 'vòng-lặp.jpg', { type: 'image/jpeg' });

    const [ms, out] = await timed(photo);

    expect(out).toBeNull();
    expect(ms).toBeLessThan(2000);
  });

  it('fails closed on a TIFF picture that has one large value zeroed again for each of its entries', async () => {
    // 300 XMP entries, each said to hold the same 1 MB.
    const entries = 300;
    const length = 1024 * KB;
    const directory = 8 + 2;
    const value = directory + (entries + 1) * 12 + 4;
    const bytes = new Uint8Array(value + length);
    bytes.set([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
    lowFirst(bytes, 8, entries + 1, 2);
    bytes.set([0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0], directory);
    for (let entry = 1; entry <= entries; entry += 1) {
      const at = directory + entry * 12;
      bytes.set([0xbc, 0x02, 7, 0], at);
      lowFirst(bytes, at + 4, length, 4);
      lowFirst(bytes, at + 8, value, 4);
    }
    bytes.fill(0x41, value);
    const scan = new File([bytes], 'nặng.tif', { type: 'image/tiff' });

    await expect(withoutLocation(scan)).resolves.toBeNull();
  });

  it('fails closed on a HEIF file of no picture, or with a track: a video, a sequence of pictures', async () => {
    // Where it was filmed, as a phone's video has it, in a box no read looks at.
    const filmed = box('moov', box('udta', box('\u00a9xyz', ascii('+11.2233+055.6677/'))));
    const files = [
      // A video, of a video's brands only, whatever its type says; and those brands with nothing after them.
      picture('phim.heic', 'image/heic', [...box('ftyp', ascii('mp42\0\0\0\0isom')), ...filmed]),
      picture('trống.heic', 'image/heic', box('ftyp', ascii('mp42\0\0\0\0isom'))),
      // A photo with a track after it.
      picture('chuỗi.heic', 'image/heic', [...heic(gpsExif('II', { gps: false })), ...filmed]),
    ];
    for (const one of files) {
      await expect(withoutLocation(one), one.name).resolves.toBeNull();
    }
    // The same photo without the track is read, and so is one whose picture's brand is only among
    // those it is compatible with (its file type box as long).
    const still = heic(gpsExif('II', { gps: false }));
    for (const one of [
      picture('một.heic', 'image/heic', still),
      picture('tương-thích.heic', 'image/heic', [...box('ftyp', ascii('iso8\0\0\0\0mif1heic')), ...still.slice(24)]),
    ]) {
      await expect(withoutLocation(one), one.name).resolves.not.toBeNull();
    }
  });

  it('fails closed on a HEIF picture in the short form, its picture and its metadata in one box', async () => {
    // Of the mif3 brand, and compatible with brands of a picture, as such a file says: after its file
    // type, one mini box and no meta, where it was taken in it with the rest of its metadata. Blanked
    // as any other box is, it would go as a picture of nothing.
    const short = picture('ngắn.avif', 'image/avif', [
      ...box('ftyp', ascii('mif3\0\0\0\0avifmif1')),
      ...box('mini', gpsExif('II')),
    ]);
    await expect(withoutLocation(short)).resolves.toBeNull();
  });

  it('looks through a picture in one pass, as soon whatever its bytes: made of what starts each pattern it looks for', async () => {
    // 16 MB of the byte five of its patterns start with: looked for one at a time, seconds.
    const bytes = new Uint8Array(16 * 1024 * KB).fill(0x68);
    bytes.set([0xff, 0xd8, ...segment(0xda, [1, 1, 0, 0, 63, 0])]);
    bytes.set([0xff, 0xd9], bytes.length - 2);
    const photo = new File([bytes], 'chữ-h.jpg', { type: 'image/jpeg' });

    const [ms, out] = await timed(photo);

    expect(out).toBe(photo);
    expect(ms).toBeLessThan(2500);
  });

  it('fails closed, and soon, on a picture of more segments, chunks, boxes, items, brands or Exif headers than any has, counted together, or whose items take more than it holds', async () => {
    const many = 300_000;
    /** `unit` `times` over, after `head` and before `tail`. */
    const repeated = (head: readonly number[], unit: readonly number[], times: number, tail: readonly number[]) => {
      const bytes = new Uint8Array(head.length + unit.length * times + tail.length);
      bytes.set(head);
      for (let at = head.length; at < head.length + unit.length * times; at += unit.length) {
        bytes.set(unit, at);
      }
      bytes.set(tail, bytes.length - tail.length);

      return bytes;
    };
    const ftyp = box('ftyp', ascii('heic\0\0\0\0mif1'));
    // A HEIF picture whose one item, of `type` (and `contentType`), is said to be stored by `iloc`.
    const heif = (type: string, iloc: Uint8Array, contentType = '') => {
      const infe = box('infe', [
        2,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        ...ascii(type),
        0,
        ...(contentType ? [...ascii(contentType), 0] : []),
      ]);
      const meta = box('meta', [
        0,
        0,
        0,
        0,
        ...box('iinf', [0, 0, 0, 0, 0, 1, ...infe]),
        ...box('iloc', Array.from(iloc)),
      ]);

      return [...ftyp, ...meta];
    };
    // Version 2: its items' count and numbers in four bytes; no offset, length, base or index: 300 000 items of no extent.
    const items = repeated([2, 0, 0, 0, 0, 0, ...highFirst4(many)], [0, 0, 0, 2, 0, 0, 0, 0, 0, 0], many, []);
    // Version 1, offsets and lengths in four bytes: its one item (XMP), in 4096 extents, each the whole file
    // (128 KB): 512 MB to blank.
    const whole = 128 * KB;
    const extents = repeated(
      [1, 0, 0, 0, 0x44, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0x10, 0x00],
      [0, 0, 0, 0, ...highFirst4(whole)],
      4096,
      [],
    );
    const xmpHeif = heif('mime', extents, 'application/rdf+xml');
    const files = [
      new File(
        [repeated([0xff, 0xd8], [0xff, 0x01], many, [...segment(0xda, [1, 1, 0, 0, 63, 0]), 0, 0xff, 0xd9])],
        'dấu.jpg',
        { type: 'image/jpeg' },
      ),
      // Fewer segments, then fewer Exif headers in its data, than any picture may have, but more of
      // them together: the reads and the look for what they left share one budget.
      new File(
        [
          repeated([0xff, 0xd8], [0xff, 0x01], 200_000, [
            ...segment(0xda, [1, 1, 0, 0, 63, 0]),
            ...repeated([], ascii('Exif\0\0'), 100_000, []),
            0xff,
            0xd9,
          ]),
        ],
        'cả-hai.jpg',
        { type: 'image/jpeg' },
      ),
      new File(
        [repeated(png([]).slice(0, 33), [0, 0, 0, 0, ...ascii('prVt'), 0, 0, 0, 0], many, chunk('IEND', []))],
        'khúc.png',
        { type: 'image/png' },
      ),
      new File([repeated(lowFirstRiff(8 * many + 4), [...ascii('JUNK'), 0, 0, 0, 0], many, [])], 'khúc.webp', {
        type: 'image/webp',
      }),
      new File([repeated(ftyp, box('free', []), many, [])], 'hộp.heic', { type: 'image/heic' }),
      // Fewer boxes, or chunks in an animation's frame, than any picture may have, but more than may be
      // read and blanked, or zeroed, together.
      new File([repeated(ftyp, box('free', []), 140_000, [])], 'hộp-trống.heic', { type: 'image/heic' }),
      new File(
        [
          repeated(
            [
              ...lowFirstRiff(4 + 8 + 16 + 8 * 140_000),
              ...ascii('ANMF'),
              ...highFirst4(16 + 8 * 140_000).reverse(),
              ...new Array<number>(16).fill(0),
            ],
            [...ascii('JUNK'), 0, 0, 0, 0],
            140_000,
            [],
          ),
        ],
        'khung.webp',
        { type: 'image/webp' },
      ),
      new File(
        [repeated([...highFirst4(8 + 4 * many + 8), ...ascii('ftypisom\0\0\0\0')], ascii('isom'), many, ascii('mif1'))],
        'nhãn.heic',
        { type: 'image/heic' },
      ),
      new File([Uint8Array.from(heif('Exif', items))], 'mục.heic', { type: 'image/heic' }),
      new File(
        [Uint8Array.from([...xmpHeif, ...new Array<number>(Math.max(0, whole - xmpHeif.length)).fill(0)])],
        'phần.heic',
        {
          type: 'image/heic',
        },
      ),
    ];
    for (const one of files) {
      const [ms, out] = await timed(one);
      expect([one.name, out]).toEqual([one.name, null]);
      expect(ms, one.name).toBeLessThan(2000);
    }
  }, 30_000);

  it('fails closed on a file it cannot read at all', async () => {
    const gone = picture('mất.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('II'))]));
    vi.spyOn(gone, 'arrayBuffer').mockRejectedValue(new DOMException('The file is gone.', 'NotReadableError'));

    await expect(withoutLocation(gone)).resolves.toBeNull();
  });
});
