import { brotliCompressSync, crc32, deflateSync } from 'node:zlib';

/**
 * Pictures that say where they were taken, built here, byte by byte, so the
 * specs carry no image files and no real place: a JPEG, a PNG, a WebP, a
 * HEIF photo and a TIFF, each with where it was taken in the places its
 * format keeps it (an Exif GPS directory, XMP, Photoshop's IPTC, a raw
 * profile), and what tells whether any of it is still in a file. For the
 * specs of what takes the location out of a picture (without-location.ts),
 * and of what makes pictures smaller (prepare-image.ts) and sends them.
 *
 * Their pixels are no picture's: nothing here is decoded, a browser's
 * decoder being stubbed in jsdom. What matters is the containers, as their
 * formats have them, and the metadata in them.
 */

/** A TIFF structure's byte order: the low byte first ("II") or the high byte first ("MM"). */
export type ByteOrder = 'II' | 'MM';

/** A TIFF directory: its fields, and the next directory of its chain (a thumbnail's, a page's). */
export interface Directory {
  fields: readonly Field[];
  next?: Directory;
}

/** A directory's field: its tag, its type, and its values, or the directory it points to (as a LONG). */
export type Field = readonly [tag: number, type: number, values: readonly number[] | Directory];

/** The bytes of `text`, a character each. */
export const ascii = (text: string): number[] => Array.from(text, (character) => character.charCodeAt(0));

/** `value` in `size` bytes, the high byte first: in eight, its four high bytes zeros, as any value here is under 4 GB. */
const highFirst = (value: number, size: number): number[] =>
  Array.from({ length: size }, (_, index) => {
    const shift = 8 * (size - 1 - index);

    return shift < 32 ? (value >>> shift) & 0xff : 0;
  });

/** The size of one value of each TIFF type, by its number: a RATIONAL's two halves are a LONG each. */
const SIZES: readonly number[] = [0, 1, 1, 2, 4, 4, 1, 1, 2, 4, 4, 4, 8, 4];

// A made-up place, on no map: 11° 22′ 33.44″ N, 55° 66′ 77.88″ E (no minute
// or second has those), 123.4 m up, at 12:34:56 by the satellites; and the
// rest of what a GPS directory may hold, in made-up words.
export const LATITUDE: readonly number[] = [11, 1, 22, 1, 3344, 100];
export const LONGITUDE: readonly number[] = [55, 1, 66, 1, 7788, 100];
const ALTITUDE: readonly number[] = [1234, 10];
const TIME: readonly number[] = [12, 1, 34, 1, 56, 1];
const DATUM = 'WGS-84\0';
const METHOD = 'ASCII\0\0\0NETWORK-FIX';
const AREA = 'ASCII\0\0\0Lane Thirteen';
// The name of a made-up place, as XMP, IPTC and a raw profile would give it.
export const PLACE = 'Nowhere Hamlet';

/** A GPS directory, with where the picture was taken: its values held apart from it, all but the shortest. */
const GPS: Directory = {
  fields: [
    [0x0000, 1, [2, 3, 0, 0]],
    [0x0001, 2, ascii('N\0')],
    [0x0002, 5, LATITUDE],
    [0x0003, 2, ascii('E\0')],
    [0x0004, 5, LONGITUDE],
    [0x0006, 5, ALTITUDE],
    [0x0007, 5, TIME],
    [0x0012, 2, ascii(DATUM)],
    [0x001b, 7, ascii(METHOD)],
    [0x001c, 7, ascii(AREA)],
  ],
};

/**
 * A TIFF structure in `order`: its header, then `root`, each directory
 * followed by its values held apart from it (over four bytes), then the
 * directories it points to, then the next of its chain.
 */
export function tiff(order: ByteOrder, root: Directory): number[] {
  const little = order === 'II';
  const out: number[] = little ? [0x49, 0x49, 42, 0, 0, 0, 0, 0] : [0x4d, 0x4d, 0, 42, 0, 0, 0, 0];
  const bytes = (value: number, size: number) => {
    const high = highFirst(value, size);

    return little ? high.reverse() : high;
  };
  const set = (at: number, value: number, size: number) => out.splice(at, size, ...bytes(value, size));
  const append = (directory: Directory): number => {
    const start = out.length;
    out.push(...new Array<number>(2 + directory.fields.length * 12 + 4).fill(0));
    set(start, directory.fields.length, 2);
    const pointers: [number, Directory][] = [];
    directory.fields.forEach(([tag, type, values], index) => {
      const entry = start + 2 + index * 12;
      set(entry, tag, 2);
      set(entry + 2, type, 2);
      if ('fields' in values) {
        set(entry + 4, 1, 4);
        pointers.push([entry + 8, values]);

        return;
      }
      const data = values.flatMap((value) => bytes(value, SIZES[type] ?? 1));
      set(entry + 4, type === 5 || type === 10 ? values.length / 2 : values.length, 4);
      if (data.length <= 4) {
        out.splice(entry + 8, data.length, ...data);
      } else {
        set(entry + 8, out.length, 4);
        out.push(...data, ...(data.length % 2 === 1 ? [0] : []));
      }
    });
    for (const [pointer, directory] of pointers) {
      set(pointer, append(directory), 4);
    }
    if (directory.next) {
      set(start + 2 + directory.fields.length * 12, append(directory.next), 4);
    }

    return start;
  };
  set(4, append(root), 4);

  return out;
}

/**
 * A photo's Exif, as a TIFF structure: its camera, its Orientation (6, a
 * quarter turn: what a phone held upright writes), and where it was taken,
 * the GPS directory pointed to from IFD0. With `thumbnail`, a second
 * directory (IFD1) with a thumbnail's fields, as a camera writes one.
 */
export function gpsExif(order: ByteOrder, { thumbnail = false, gps = true } = {}): number[] {
  return tiff(order, {
    fields: [[0x010f, 2, ascii('Camera\0')], [0x0112, 3, [6]], ...(gps ? [[0x8825, 4, GPS] as const] : [])],
    ...(thumbnail
      ? {
          next: {
            fields: [
              [0x0103, 3, [6]],
              [0x0201, 4, [0]],
              [0x0202, 4, [0]],
            ],
          },
        }
      : {}),
  });
}

/**
 * Exif with where the photo was taken pointed to from the wrong directory:
 * the Exif one (0x8769, with when it was taken), not IFD0, as no camera
 * should write it, but a reader may still find it.
 */
export function gpsInExifDirectory(order: ByteOrder): number[] {
  return tiff(order, {
    fields: [
      [0x0112, 3, [6]],
      [
        0x8769,
        4,
        {
          fields: [
            [0x9003, 2, ascii('2001:02:03 04:05:06\0')],
            [0x8825, 4, GPS],
          ],
        },
      ],
    ],
  });
}

/**
 * An XMP packet that says where the picture was taken: its coordinates, and
 * its city's name. Its Exif properties have the prefix `exif` most writers
 * give them, or another (`prefix`): XMP lets each writer choose.
 */
export const xmpPacket = (prefix = 'exif'): number[] =>
  ascii(
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about=""' +
      ` xmlns:${prefix}="http://ns.adobe.com/exif/1.0/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"` +
      ` ${prefix}:GPSLatitude="11,22.5573N" ${prefix}:GPSLongitude="55,67.298E" photoshop:City="${PLACE}"/>` +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>',
  );

/** The XMP packet most writers write, its Exif properties prefixed `exif`. */
export const XMP_PACKET = xmpPacket();

/** IPTC's records (IIM) for a city and a country, as Photoshop keeps them: each 0x1C, its record, its tag, its length. */
const IPTC = [0x5a, 0x65].flatMap((tag) => [0x1c, 0x02, tag, ...highFirst(PLACE.length, 2), ...ascii(PLACE)]);

/** Photoshop's resources (a JPEG's APP13), with IPTC's records in one ("8BIM", 0x0404). */
export const PHOTOSHOP = [
  ...ascii('Photoshop 3.0\0'),
  ...ascii('8BIM'),
  0x04,
  0x04,
  0,
  0,
  ...highFirst(IPTC.length, 4),
  ...IPTC,
  ...(IPTC.length % 2 === 1 ? [0] : []),
];

/** A JPEG segment: its marker, its length (which counts itself, not the marker), and its data. */
export const segment = (marker: number, data: readonly number[]): number[] => [
  0xff,
  marker,
  ...highFirst(data.length + 2, 2),
  ...data,
];

/** A JPEG's Exif segment (APP1): "Exif", two zeros, then the TIFF structure. */
export const exifSegment = (exif: readonly number[]): number[] => segment(0xe1, [...ascii('Exif\0\0'), ...exif]);

/** A JPEG's XMP segment (APP1). */
export const xmpSegment = (): number[] => segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/\0'), ...XMP_PACKET]);

/**
 * A scan's entropy-coded data, `size` bytes long: what would be marker
 * bytes is stuffed (0xFF 0x00), and restart markers (0xFF 0xD0 to 0xD7) come
 * between its intervals, as an encoder writes them; zeros for the rest.
 */
const entropy = (size: number): number[] => {
  const start = [0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56, 0xff, 0x00, 0xd9, 0xff, 0xd1, 0x78];

  return [...start, ...new Array<number>(Math.max(0, size - start.length)).fill(0)];
};

/** Tables and a frame, as a baseline (0xC0) or progressive (0xC2) JPEG has them before its scans: not real ones. */
const TABLES = (frame: number) => [
  ...segment(0xdb, [0, ...new Array<number>(64).fill(1)]),
  ...segment(frame, [8, 0, 24, 0, 32, 1, 1, 0x11, 0]),
  ...segment(0xc4, [0, ...new Array<number>(16).fill(0)]),
];

/** A scan's header (SOS), then its entropy-coded data. */
const scan = (size: number): number[] => [...segment(0xda, [1, 1, 0, 0, 63, 0]), ...entropy(size)];

/**
 * A JPEG: its start (SOI), a JFIF header, `metadata` (segments), tables and
 * a frame, its scans (several, with a table between them, for a progressive
 * one; the last with `entropy` bytes of data), and its end (EOI); then
 * `after`, what a phone puts after the first picture (a second one, a
 * video).
 */
export function jpeg(
  metadata: readonly number[][],
  { entropy: size = 4096, progressive = false, after = [] as readonly number[] } = {},
): number[] {
  const head = [
    0xff,
    0xd8,
    ...segment(0xe0, [...ascii('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...metadata.flat(),
    ...TABLES(progressive ? 0xc2 : 0xc0),
  ];
  const scans = progressive
    ? [...scan(64), ...segment(0xc4, [0x10, ...new Array<number>(16).fill(0)]), ...scan(64)]
    : [];

  return [...head, ...scans, ...scan(size), 0xff, 0xd9, ...after];
}

/** A JPEG's multi-picture index (APP2, "MPF"), as a phone writes it for the pictures after the first: not a real one. */
export const MPF_SEGMENT = segment(0xe2, [...ascii('MPF\0'), ...tiff('MM', { fields: [[0xb000, 7, ascii('0100')]] })]);

/** A PNG chunk: its length, its name, its data, and its checksum (CRC-32 of its name and data). */
export const chunk = (name: string, data: readonly number[]): number[] => {
  const body = [...ascii(name), ...data];

  return [...highFirst(data.length, 4), ...body, ...highFirst(crc32(Uint8Array.from(body)), 4)];
};

/** A PNG text chunk (tEXt), keyed. */
export const textChunk = (keyword: string, text: string): number[] =>
  chunk('tEXt', [...ascii(keyword), 0, ...ascii(text)]);

/** XMP in a PNG: an iTXt chunk keyed "XML:com.adobe.xmp", uncompressed, with no language. */
export const XMP_CHUNK = chunk('iTXt', [...ascii('XML:com.adobe.xmp'), 0, 0, 0, 0, 0, ...XMP_PACKET]);

/** `bytes` as ImageMagick writes a raw profile: its kind, its length, then its bytes in hex, a line each 36. */
export function rawProfile(kind: string, bytes: readonly number[]): string {
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const lines = hex.match(/.{1,72}/g) ?? [];

  return `\n${kind}\n${String(bytes.length).padStart(8)}\n${lines.join('\n')}\n`;
}

/**
 * A PNG: its signature, its header (IHDR), `metadata` (chunks), its image
 * data (IDAT: `size` bytes, stored rather than compressed, so the file is
 * as large as asked) and its end (IEND).
 */
export function png(metadata: readonly number[][], { size = 4096 } = {}): number[] {
  const header = [...highFirst(64, 4), ...highFirst(48, 4), 8, 2, 0, 0, 0];
  const pixels = Array.from(deflateSync(new Uint8Array(size), { level: 0 }));

  return [
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', header),
    ...metadata.flat(),
    ...chunk('IDAT', pixels),
    ...chunk('IEND', []),
  ];
}

/** A RIFF chunk of a WebP: its name, its size (the low byte first), its data, padded to an even length. */
export const riffChunk = (name: string, data: readonly number[]): number[] => [
  ...ascii(name),
  ...highFirst(data.length, 4).reverse(),
  ...data,
  ...(data.length % 2 === 1 ? [0] : []),
];

/**
 * A WebP: its RIFF header, an extended header (VP8X) whose flags say it
 * has Exif (0x08) and XMP (0x04), or moves (0x02), its picture (VP8, of
 * `size` bytes, an odd number by default, so padded), and `metadata`
 * (chunks).
 */
export function webp(metadata: readonly number[][], { flags = 0x0c, size = 301 } = {}): number[] {
  const body = [
    ...ascii('WEBP'),
    ...riffChunk('VP8X', [flags, 0, 0, 0, 63, 0, 0, 47, 0, 0]),
    ...riffChunk('VP8 ', new Array<number>(size).fill(0x2a)),
    ...metadata.flat(),
  ];

  return [...ascii('RIFF'), ...highFirst(body.length, 4).reverse(), ...body];
}

/** An ISO box: its size, its type, its contents. */
export const box = (type: string, contents: readonly number[]): number[] => [
  ...highFirst(contents.length + 8, 4),
  ...ascii(type),
  ...contents,
];

/** A full box: a box whose contents start with its version and flags. */
const fullBox = (type: string, version: number, contents: readonly number[]): number[] =>
  box(type, [version, 0, 0, 0, ...contents]);

/** How a HEIF item is stored (iloc): in the file (0) or in the item data box (1), from `base`, in its extents. */
export interface Stored {
  method: 0 | 1 | 2;
  base: number;
  extents: readonly [offset: number, length: number][];
}

/**
 * How a HEIF photo's boxes are written, of the versions and sizes the
 * format allows: the item location box's version (`iloc`: 0 has no way to
 * say how an item is stored, 2 has items numbered in four bytes), and the
 * sizes of its offsets, lengths, base offsets and extents' indexes (4 or 8;
 * 0, 4 or 8 for the last two); the item information box's version (`iinf`:
 * 1 counts its entries in four bytes) and its entries' (`infe`: 3 numbers
 * an item in four bytes).
 */
export interface HeifBoxes {
  iloc: 0 | 1 | 2;
  offset: 4 | 8;
  length: 4 | 8;
  base: 0 | 4 | 8;
  index: 0 | 4 | 8;
  iinf: 0 | 1;
  infe: 2 | 3;
}

/** The boxes most HEIC photos have: iloc 1, with offsets, lengths and base offsets in four bytes; iinf 0, infe 2. */
const HEIC_BOXES: HeifBoxes = { iloc: 1, offset: 4, length: 4, base: 4, index: 0, iinf: 0, infe: 2 };

/**
 * A HEIF photo (HEIC): its file type, its metadata (meta: the handler, the
 * primary item, the items' information, where each is, and item data), and
 * its media data. Its items are the picture (hvc1, not a real one), its
 * Exif (a TIFF structure after the four bytes that say where it starts, and
 * "Exif" with two zeros), and XMP (a "mime" item of "application/rdf+xml").
 *
 * Stored in the file (`method` 0), the Exif item is in the media data, cut
 * in two at `split` (a place in the item) with 16 bytes of 0xFF between its
 * parts, and after a base offset when `base`. Stored as `method` 1 or 2, it
 * is in the item data box (idat), first, whole: as the item data says for
 * 1, and for 2, a way the editor does not read (an offset into another
 * item), laid out as 1 is, so that only how it says it is stored tells
 * them apart. The XMP item (`xmp`, of `xmpType`) is in the item data box
 * (`xmpInIdat`) or the media data. The picture's data is `size` bytes.
 * `boxes` says how the boxes are written (HeifBoxes); `moreItems` says the
 * item location box holds that many items more than it does, a box of
 * free space after it reading, past its end, as one with no extent.
 */
export function heic(
  exif: readonly number[],
  {
    split = 0,
    base = false,
    xmpInIdat = false,
    method = 0 as 0 | 1 | 2,
    size = 512,
    xmp = XMP_PACKET as readonly number[],
    xmpType = 'application/rdf+xml',
    boxes = HEIC_BOXES as Partial<HeifBoxes>,
    moreItems = 0,
  } = {},
): number[] {
  const how: HeifBoxes = { ...HEIC_BOXES, ...boxes };
  const item = [...highFirst(6, 4), ...ascii('Exif\0\0'), ...exif];
  const picture = new Array<number>(size).fill(0x33);
  const gap = new Array<number>(16).fill(0xff);
  const exifInIdat = method !== 0;
  const inFile = exifInIdat ? [] : item;
  const cut = split > 0 && !exifInIdat ? split : inFile.length;
  const media = [
    ...picture,
    ...inFile.slice(0, cut),
    ...(cut < inFile.length ? gap : []),
    ...inFile.slice(cut),
    ...(xmpInIdat ? [] : xmp),
  ];
  const idat = [...(exifInIdat ? item : []), ...(xmpInIdat ? xmp : [])];
  const ftyp = box('ftyp', [...ascii('heic'), 0, 0, 0, 0, ...ascii('mif1heic')]);
  // Where each item is, once the media data's place is known: the boxes before it keep their size.
  const meta = (mediaAt: number) => {
    const exifAt = mediaAt + picture.length;
    const baseOffset = base && !exifInIdat ? exifAt - 8 : 0;
    const exifStored: Stored = exifInIdat
      ? { method, base: 0, extents: [[0, item.length]] }
      : {
          method,
          base: baseOffset,
          extents:
            cut < item.length
              ? [
                  [exifAt - baseOffset, cut],
                  [exifAt + cut + gap.length - baseOffset, item.length - cut],
                ]
              : [[exifAt - baseOffset, item.length]],
        };
    const xmpStored: Stored = xmpInIdat
      ? { method: 1, base: 0, extents: [[exifInIdat ? item.length : 0, xmp.length]] }
      : {
          method: 0,
          base: 0,
          extents: [[exifAt + inFile.length + (cut < inFile.length ? gap.length : 0), xmp.length]],
        };
    const stored: [number, Stored][] = [
      [1, { method: 0, base: 0, extents: [[mediaAt, picture.length]] }],
      [2, exifStored],
      [3, xmpStored],
    ];
    const numbered = how.iloc < 2 ? 2 : 4;
    const iloc = fullBox('iloc', how.iloc, [
      (how.offset << 4) | how.length,
      (how.base << 4) | (how.iloc > 0 ? how.index : 0),
      ...highFirst(stored.length + moreItems, numbered),
      ...stored.flatMap(([id, { method: itemMethod, base: from, extents }]) => [
        ...highFirst(id, numbered),
        ...(how.iloc > 0 ? highFirst(itemMethod, 2) : []),
        ...highFirst(0, 2),
        ...highFirst(from, how.base),
        ...highFirst(extents.length, 2),
        ...extents.flatMap(([offset, length], index) => [
          ...(how.iloc > 0 ? highFirst(index + 1, how.index) : []),
          ...highFirst(offset, how.offset),
          ...highFirst(length, how.length),
        ]),
      ]),
    ]);
    // Read as an item past the box's end: its number, how it is stored and its reference (the box's size and
    // type), then no base offset, no extent.
    const free = moreItems > 0 ? box('free', new Array<number>(8).fill(0)) : [];
    const infe = (id: number, type: string, contentType = '') =>
      fullBox('infe', how.infe, [
        ...highFirst(id, how.infe === 2 ? 2 : 4),
        0,
        0,
        ...ascii(type),
        0,
        ...(contentType ? [...ascii(contentType), 0] : []),
      ]);

    return fullBox('meta', 0, [
      ...fullBox('hdlr', 0, [0, 0, 0, 0, ...ascii('pict'), ...new Array<number>(13).fill(0)]),
      ...fullBox('pitm', 0, highFirst(1, 2)),
      ...fullBox('iinf', how.iinf, [
        ...highFirst(3, how.iinf === 0 ? 2 : 4),
        ...infe(1, 'hvc1'),
        ...infe(2, 'Exif'),
        ...infe(3, 'mime', xmpType),
      ]),
      ...iloc,
      ...free,
      ...box('idat', idat),
    ]);
  };
  const mediaAt = ftyp.length + meta(0).length + 8;

  return [...ftyp, ...meta(mediaAt), ...box('mdat', media)];
}

/**
 * A JPEG XL picture in its container: its signature box, its file type, its
 * Exif in a box compressed with Brotli ("brob", as cjxl writes it by
 * default), so that none of it shows in the file's bytes, and its
 * codestream, not a real one.
 */
export function jxl(exif: readonly number[]): number[] {
  const compressed = Array.from(brotliCompressSync(Uint8Array.from([0, 0, 0, 0, ...exif])));

  return [
    ...box('JXL ', [0x0d, 0x0a, 0x87, 0x0a]),
    ...box('ftyp', [...ascii('jxl '), 0, 0, 0, 0, ...ascii('jxl ')]),
    ...box('brob', [...ascii('Exif'), ...compressed]),
    ...box('jxlc', [0xff, 0x0a, ...new Array<number>(254).fill(0x21)]),
  ];
}

/**
 * A BigTIFF picture, in `order`: its header (43, not 42, with offsets in
 * eight bytes), and one directory of entries 20 bytes long, its size, its
 * Orientation and where it was taken, a GPS directory pointed to as an IFD8
 * (18), with the latitude and the longitude held apart from it; its pixels
 * after it, not real ones.
 */
export function bigTiff(order: ByteOrder): number[] {
  const little = order === 'II';
  const bytes = (value: number, size: number) => (little ? highFirst(value, size).reverse() : highFirst(value, size));
  const entry = (tag: number, type: number, count: number, value: number[]) => [
    ...bytes(tag, 2),
    ...bytes(type, 2),
    ...bytes(count, 8),
    ...value,
    ...new Array<number>(8 - value.length).fill(0),
  ];
  const directory = (entries: number[][], next = 0) => [
    ...bytes(entries.length, 8),
    ...entries.flat(),
    ...bytes(next, 8),
  ];
  const rational = (values: readonly number[]) => values.flatMap((value) => bytes(value, 4));
  // The header, then IFD0 (3 entries) at 16, the GPS directory after it, then their values.
  const ifd0At = 16;
  const gpsAt = ifd0At + 8 + 3 * 20 + 8;
  const valuesAt = gpsAt + 8 + 2 * 20 + 8;
  const ifd0 = directory([
    entry(0x0100, 3, 1, bytes(64, 2)),
    entry(0x0112, 3, 1, bytes(6, 2)),
    entry(0x8825, 18, 1, bytes(gpsAt, 8)),
  ]);
  const gps = directory([entry(0x0002, 5, 3, bytes(valuesAt, 8)), entry(0x0004, 5, 3, bytes(valuesAt + 24, 8))]);

  return [
    ...(little ? [0x49, 0x49, 43, 0] : [0x4d, 0x4d, 0, 43]),
    ...bytes(8, 2),
    ...bytes(0, 2),
    ...bytes(ifd0At, 8),
    ...ifd0,
    ...gps,
    ...rational(LATITUDE),
    ...rational(LONGITUDE),
    ...new Array<number>(512).fill(0x55),
  ];
}

/**
 * A TIFF picture: its own TIFF structure, with its size, its Orientation,
 * XMP held as a value (700), and where it was taken (the GPS directory);
 * its pixels after it, not real ones.
 */
export function tiffPicture(order: ByteOrder): number[] {
  return [
    ...tiff(order, {
      fields: [
        [0x0100, 3, [64]],
        [0x0101, 3, [48]],
        [0x0112, 3, [6]],
        [0x02bc, 1, XMP_PACKET],
        [0x8825, 4, GPS],
      ],
    }),
    ...new Array<number>(1024).fill(0x55),
  ];
}

/** Where the second directory (IFD1) of the TIFF structure `exif` starts, from the structure's start; 0 for none. */
export function nextDirectory(exif: readonly number[]): number {
  const view = new DataView(Uint8Array.from(exif).buffer);
  const little = view.getUint16(0) === 0x4949;
  const first = view.getUint32(4, little);

  return view.getUint32(first + 2 + view.getUint16(first, little) * 12, little);
}

/** Where the TIFF structure after the first Exif header of `bytes` ("Exif" and two zeros, then a TIFF header) starts; -1 for none. */
export function exifAt(bytes: Uint8Array): number {
  for (let at = indexOf(bytes, ascii('Exif\0\0')); at >= 0; at = indexOf(bytes, ascii('Exif\0\0'), at + 1)) {
    if (['II*\0', 'MM\0*'].includes(String.fromCharCode(...bytes.subarray(at + 6, at + 10)))) {
      return at + 6;
    }
  }

  return -1;
}

/** Where `bytes` hold `pattern` first, from `from`; -1 when they do not. */
export function indexOf(bytes: Uint8Array, pattern: readonly number[], from = 0): number {
  outer: for (let at = from; at + pattern.length <= bytes.length; at += 1) {
    for (let index = 0; index < pattern.length; index += 1) {
      if (bytes[at + index] !== pattern[index]) {
        continue outer;
      }
    }

    return at;
  }

  return -1;
}

/**
 * What is still in `bytes`, the whole of a file, of where its picture was
 * taken, as the fixtures above put it there: the GPS directory's tag
 * (0x8825, in either byte order, anywhere), the latitude's and longitude's
 * exact RATIONALs, the height's and the time's, the map's datum, how the
 * place was found and its name, XMP's `exif:GPS` properties (and its
 * latitude, whatever its prefix), its wrapper and its namespaces,
 * Photoshop's resources, the place's name as XMP, IPTC and a raw profile
 * give it, and a raw profile's keyword. Empty when none of it is.
 */
export function locationIn(bytes: Uint8Array): string[] {
  const rational = (values: readonly number[], order: ByteOrder) =>
    values.flatMap((value) => (order === 'II' ? highFirst(value, 4).reverse() : highFirst(value, 4)));
  const hex = (values: number[]) => ascii(values.map((byte) => byte.toString(16).padStart(2, '0')).join(''));
  const evidence: [string, number[]][] = [
    ['the GPS tag, high byte first', [0x88, 0x25]],
    ['the GPS tag, low byte first', [0x25, 0x88]],
    ...(['II', 'MM'] as const).flatMap((order): [string, number[]][] => [
      [`the latitude (${order})`, rational(LATITUDE, order)],
      [`the longitude (${order})`, rational(LONGITUDE, order)],
      [`the latitude in hex (${order})`, hex(rational(LATITUDE, order))],
      [`the height (${order})`, rational(ALTITUDE, order)],
      [`the time (${order})`, rational(TIME, order)],
    ]),
    ['the map datum', ascii(DATUM)],
    ['how the place was found', ascii(METHOD.slice(8))],
    ["the area's name", ascii(AREA.slice(8))],
    ['exif:GPS', ascii('exif:GPS')],
    ["XMP's latitude, whatever its prefix", ascii('GPSLatitude')],
    ["XMP's wrapper", ascii('adobe:ns:meta/')],
    ['the XMP namespace', ascii('http://ns.adobe.com/xap/1.0/')],
    ["Exif's XMP namespace", ascii('http://ns.adobe.com/exif/1.0/')],
    ['Photoshop 3.0', ascii('Photoshop 3.0')],
    ["the place's name", ascii(PLACE)],
    ['a raw profile', ascii('Raw profile type')],
  ];

  return evidence.filter(([, pattern]) => indexOf(bytes, pattern) >= 0).map(([name]) => name);
}

/**
 * The value of `tag` in the first directory (IFD0) of the TIFF structure at
 * `start` in `bytes`, for a field of one SHORT (an Orientation); null when
 * it has none.
 */
export function shortField(bytes: Uint8Array, start: number, tag: number): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start);
  const little = view.getUint16(0) === 0x4949;
  const directory = view.getUint32(4, little);
  for (let index = 0; index < view.getUint16(directory, little); index += 1) {
    const entry = directory + 2 + index * 12;
    if (view.getUint16(entry, little) === tag) {
      return view.getUint16(entry + 8, little);
    }
  }

  return null;
}

/** Whether every chunk of the PNG in `bytes` has the checksum its name and data have, from its signature to its end. */
export function pngChecksumsHold(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    if (view.getUint32(at + 8 + length) !== crc32(bytes.subarray(at + 4, at + 8 + length))) {
      return false;
    }
    at += 12 + length;
  }

  return true;
}

/** The names of the chunks of a PNG (`bytes`), in their order. */
export function pngChunks(bytes: Uint8Array): string[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const names: string[] = [];
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    names.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
  }

  return names;
}

/** The chunks of a WebP (`bytes`), each its name and size, and the size its RIFF header gives. */
export function webpChunks(bytes: Uint8Array): { riff: number; chunks: [string, number][] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: [string, number][] = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    chunks.push([String.fromCharCode(...bytes.subarray(at, at + 4)), size]);
    at += 8 + size + (size % 2);
  }

  return { riff: view.getUint32(4, true), chunks };
}

/** The bytes of `file`. */
export const bytesOf = async (file: Blob): Promise<Uint8Array> => new Uint8Array(await file.arrayBuffer());

/** `value` in four bytes at `at` of `bytes`, the high byte first, or the low byte first. */
const fourAt = (bytes: Uint8Array, at: number, value: number, little = false): void => {
  const high = highFirst(value, 4);
  bytes.set(little ? high.reverse() : high, at);
};

/**
 * A picture of `type` with nothing in it to take out, `size` bytes long, or
 * as long as the least its container takes where that is more: a JPEG (a
 * scan's header, then zeros for its data), a PNG (its header, then its image
 * data), a WebP (its picture), a HEIF photo (HEIC, HEIF, AVIF: its file type,
 * then its media data) or a TIFF (an empty directory, then its pixels); zeros
 * for any other type. Its pixels are no picture's, and nothing here decodes:
 * it is what a spec sends where what the picture holds does not matter, and
 * withoutLocation lets it go as it is.
 */
export function plainPicture(type: string, size: number): Uint8Array<ArrayBuffer> {
  const sized = (least: number) => new Uint8Array(Math.max(size, least));
  switch (type.split(';')[0]?.trim().toLowerCase()) {
    case 'image/jpeg': {
      const out = sized(14);
      out.set([0xff, 0xd8, ...segment(0xda, [1, 1, 0, 0, 63, 0])]);
      out.set([0xff, 0xd9], out.length - 2);

      return out;
    }
    case 'image/png': {
      const out = sized(57);
      out.set([
        0x89,
        0x50,
        0x4e,
        0x47,
        0x0d,
        0x0a,
        0x1a,
        0x0a,
        ...chunk('IHDR', [0, 0, 0, 64, 0, 0, 0, 48, 8, 2, 0, 0, 0]),
      ]);
      const data = out.length - 57;
      fourAt(out, 33, data);
      out.set(ascii('IDAT'), 37);
      fourAt(out, 41 + data, crc32(out.subarray(37, 41 + data)));
      out.set(chunk('IEND', []), out.length - 12);

      return out;
    }
    case 'image/webp': {
      // Every WebP is an even number of bytes long: one more for an odd `size`.
      const out = new Uint8Array(Math.max(size + (size % 2), 22));
      out.set(ascii('RIFF'));
      fourAt(out, 4, out.length - 8, true);
      out.set([...ascii('WEBP'), ...ascii('VP8 ')], 8);
      fourAt(out, 16, out.length - 20, true);

      return out;
    }
    case 'image/heic':
    case 'image/heif':
    case 'image/avif': {
      const ftyp = box('ftyp', [...ascii(type.endsWith('avif') ? 'avif' : 'heic'), 0, 0, 0, 0, ...ascii('mif1')]);
      const out = sized(ftyp.length + 8);
      out.set(ftyp);
      fourAt(out, ftyp.length, out.length - ftyp.length);
      out.set(ascii('mdat'), ftyp.length + 4);

      return out;
    }
    case 'image/tiff': {
      const out = sized(14);
      out.set([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

      return out;
    }
    default:
      return new Uint8Array(size);
  }
}
