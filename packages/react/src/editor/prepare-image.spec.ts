import {
  bytesOf,
  chunk,
  exifAt,
  exifSegment,
  gpsExif,
  heic,
  indexOf,
  jpeg,
  locationIn,
  MPF_SEGMENT,
  nextDirectory,
  PHOTOSHOP,
  PLACE,
  plainPicture,
  png as pngWith,
  pngChecksumsHold,
  rawProfile,
  riffChunk,
  segment,
  shortField,
  textChunk,
  tiff,
  webp as webpWith,
  webpChunks,
  XMP_CHUNK,
  XMP_PACKET,
  xmpSegment,
} from '@testing/picture-metadata';

import type { ImagePolicy } from '../models/image-policy.model.js';
import { canPrepare, prepareImage, SMALL_IMAGE_SIZE } from './prepare-image.js';

const KB = 1024;

/**
 * A picture of `size` bytes with nothing in it to take out (plainPicture),
 * of its type, or of the one its name says when it came with none (a HEIC
 * or HEIF photo).
 */
const file = (name: string, type: string, size: number): File =>
  new File([plainPicture(type || (/\.(heic|heif|hif)$/i.test(name) ? 'image/heic' : ''), size)], name, {
    type,
    lastModified: 1_700_000_000_000,
  });

/** A picture of `bytes`, as a phone or a file manager hands one over. */
const picture = (name: string, type: string, bytes: ArrayLike<number>): File =>
  new File([Uint8Array.from(bytes)], name, { type, lastModified: 1_700_000_000_000 });

/** The bytes of `value`, a character each: a chunk's name, a signature. */
const ascii = (value: string): number[] => Array.from(value, (character) => character.charCodeAt(0));
/** `value` in four bytes, the high byte first (PNG), or the low byte first (WebP). */
const highFirst = (value: number): number[] => [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff);
const lowFirst = (value: number): number[] => highFirst(value).reverse();

/**
 * A PNG of `size` bytes: its signature, then each chunk by its name, with
 * as many bytes of data as given, its image data (IDAT) as many as make up
 * the size, then its end (IEND). Its checksums are zeros: nothing here
 * checks one.
 */
const png = (size: number, ...chunks: [name: string, size?: number][]): Uint8Array => {
  const listed = chunks.reduce((sum, [, length = 0]) => sum + 12 + length, 0);
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let at = 8;
  for (const [name, length = 0] of chunks) {
    const data = name === 'IDAT' ? size - 8 - listed - 12 : length;
    bytes.set([...highFirst(data), ...ascii(name)], at);
    at += 12 + data;
  }
  bytes.set([...highFirst(0), ...ascii('IEND')], at);

  return bytes;
};

/**
 * A WebP of `size` bytes, an even number, as every WebP is: its RIFF
 * header, then each chunk by its name, with its data, padded to an even
 * length, the last as long as makes up the size.
 */
const webp = (size: number, ...chunks: [name: string, data: number[]][]): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set([...ascii('RIFF'), ...lowFirst(size - 8), ...ascii('WEBP')]);
  let at = 12;
  chunks.forEach(([name, data], index) => {
    const length = index === chunks.length - 1 ? size - at - 8 : data.length;
    bytes.set([...ascii(name), ...lowFirst(length), ...data], at);
    at += 8 + length + (length % 2);
  });

  return bytes;
};

/**
 * A WebP animation of `size` bytes: `chunks`, then a frame whose picture
 * (VP8L) takes up the rest, after the frame's header.
 */
const animation = (size: number, ...chunks: [name: string, data: number[]][]): Uint8Array => {
  const bytes = webp(size, ...chunks, ['ANMF', []]);
  // Where the frame starts: after the RIFF header and each chunk, padded.
  const frame = chunks.reduce((at, [, data]) => at + 8 + data.length + (data.length % 2), 12);
  // After the frame's own name and size, and its header: its picture's.
  bytes.set([...ascii('VP8L'), ...lowFirst(size - frame - 32)], frame + 24);

  return bytes;
};

/** `bytes` starting with `start` instead: a signature no PNG or WebP has. */
const startingWith = (bytes: Uint8Array, start: readonly number[]): Uint8Array => {
  bytes.set(start);

  return bytes;
};

/** What `prepareImage` made of `file` under `policy`: a picture to send, as it must be. */
async function prepared(file: File, policy?: ImagePolicy | false): Promise<File> {
  const ready = await prepareImage(file, policy);
  expect(ready, file.name).not.toBeNull();

  return ready!;
}

/** What a canvas was asked to do: its size, whether it was painted white, what was drawn, how it was encoded. */
interface Painted {
  width: number;
  height: number;
  filled: boolean;
  drawn: { width: number; height: number } | null;
  encoded: { type: string; quality: number | undefined } | null;
}

/**
 * jsdom decodes and draws nothing: these stand in for the browser's
 * `createImageBitmap` and OffscreenCanvas. A picture decodes to the size the
 * test gives for its name; the encoder writes `size` bytes of the type asked
 * (or `writes`, whatever was asked; or a PNG for a type it `cannot` write),
 * or fails when told to.
 */
describe('prepareImage', () => {
  let sizes: Record<string, { width: number; height: number }>;
  let decoded: { name: string; options: ImageBitmapOptions | undefined }[];
  let closed: string[];
  let painted: Painted[];
  let encoder: { size: number; writes?: string; cannot?: string[]; fails?: boolean };

  const paint = (canvas: Painted) => ({
    fillStyle: '',
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillRect: () => {
      canvas.filled = true;
    },
    drawImage: (_bitmap: unknown, _x: number, _y: number, width: number, height: number) => {
      canvas.drawn = { width, height };
    },
  });
  const encode = (canvas: Painted, type: string, quality: number | undefined): Blob => {
    if (encoder.fails) {
      throw new Error('could not encode');
    }
    canvas.encoded = { type, quality };

    const written = encoder.writes ?? (encoder.cannot?.includes(type) ? 'image/png' : type);

    return new Blob([new Uint8Array(encoder.size)], { type: written });
  };

  class FakeOffscreenCanvas {
    private readonly painted: Painted;

    public constructor(width: number, height: number) {
      this.painted = { width, height, filled: false, drawn: null, encoded: null };
      painted.push(this.painted);
    }

    public getContext() {
      return paint(this.painted);
    }

    public convertToBlob(options: { type: string; quality?: number }) {
      return Promise.resolve().then(() => encode(this.painted, options.type, options.quality));
    }
  }

  beforeEach(() => {
    sizes = {};
    decoded = [];
    closed = [];
    painted = [];
    encoder = { size: 300 * KB };
    vi.stubGlobal('createImageBitmap', async (source: File, options?: ImageBitmapOptions) => {
      decoded.push({ name: source.name, options });
      const size = sizes[source.name];
      if (!size) {
        throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
      }

      return { ...size, close: () => closed.push(source.name) };
    });
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('takes a HEIC photo that came with no type for one, by its name', async () => {
    const photo = file('IMG_0001.HEIC', '', 2000 * KB);
    sizes[photo.name] = { width: 4032, height: 3024 };
    expect(canPrepare(photo, undefined)).toBe(true);

    const ready = await prepared(photo);

    expect([ready.name, ready.type, ready.size]).toEqual(['IMG_0001.jpg', 'image/jpeg', 300 * KB]);
    expect(painted.at(-1)).toMatchObject({ width: 2048, height: 1536, filled: true });
  });

  it("cleans a GIF, never encoding it again, as it may move: one it can't read goes as it is", async () => {
    const start = [...ascii('GIF89a'), 2, 0, 2, 0, 0, 0, 0];
    const frame = [0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 2, 2, 0x4c, 0x01, 0];
    const note = [0x21, 0xfe, 5, ...ascii('Place'), 0];
    const moving = picture('quay.gif', 'image/gif', [...start, ...note, ...frame, 0x3b]);
    const odd = picture('lạ.gif', 'image/gif', [...start, 7, 7, 7]);
    sizes[moving.name] = sizes[odd.name] = { width: 4000, height: 3000 };

    expect(canPrepare(moving, undefined)).toBe(true);
    for (const shrink of [true, false]) {
      const sent = await prepareImage(moving, undefined, { shrink });
      expect([...(await bytesOf(sent!))]).toEqual([...start, ...frame, 0x3b]);
    }
    expect(await prepareImage(odd, undefined)).toBe(odd);
    expect(await prepareImage(moving, false)).toBe(moving);
    expect(decoded).toEqual([]);
    expect(painted).toEqual([]);
  });

  it('leaves an SVG, what is no picture, and any picture with the policy off as they are, unread', async () => {
    const read = [vi.spyOn(Blob.prototype, 'arrayBuffer'), vi.spyOn(Blob.prototype, 'slice')];
    // Whatever they hold: an SVG is never touched, nor is a picture with the
    // policy off, where it was taken included.
    const located = jpeg([exifSegment(gpsExif('II'))], { entropy: 300 * KB });
    const untouched = [
      picture('logo.svg', 'image/svg+xml', [...ascii('<svg>'), ...XMP_PACKET, ...ascii('</svg>')]),
      file('tài-liệu.pdf', 'application/pdf', 3000 * KB),
    ];
    for (const one of untouched) {
      sizes[one.name] = { width: 4000, height: 3000 };
      expect([one.name, canPrepare(one, undefined)]).toEqual([one.name, false]);
      expect(await prepareImage(one, undefined)).toBe(one);
    }
    const photo = picture('ảnh.jpg', 'image/jpeg', located);
    sizes[photo.name] = { width: 4000, height: 3000 };
    expect(canPrepare(photo, false)).toBe(false);
    expect(await prepareImage(photo, false)).toBe(photo);

    expect(read.map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
    expect(decoded).toEqual([]);
    expect(painted).toEqual([]);
  });

  it('sends a picture under 100 KB as it is, never decoded, when it has nothing to take out', async () => {
    const small = picture('nhỏ.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('MM', { gps: false }))]));
    sizes[small.name] = { width: 4000, height: 3000 };
    expect(small.size).toBeLessThan(SMALL_IMAGE_SIZE);
    expect(canPrepare(small, undefined)).toBe(true);

    expect(await prepareImage(small, undefined)).toBe(small);
    expect([decoded, painted]).toEqual([[], []]);
  });

  it('scales a large photo down to 2048 on its long edge, the right way up, as a JPEG at 0.82 on white', async () => {
    const photo = file('IMG_0001.JPG', 'image/jpeg', 3000 * KB);
    sizes[photo.name] = { width: 3024, height: 4032 };

    const ready = await prepared(photo);

    expect(decoded).toEqual([{ name: 'IMG_0001.JPG', options: { imageOrientation: 'from-image' } }]);
    expect(painted).toEqual([
      {
        width: 1536,
        height: 2048,
        filled: true,
        drawn: { width: 1536, height: 2048 },
        encoded: { type: 'image/jpeg', quality: 0.82 },
      },
    ]);
    // Still a JPEG: its name stays as it was.
    expect([ready.name, ready.type, ready.size, ready.lastModified]).toEqual([
      'IMG_0001.JPG',
      'image/jpeg',
      300 * KB,
      photo.lastModified,
    ]);
    expect(closed).toEqual(['IMG_0001.JPG']);
  });

  it("names the photo after its new type, with a bare type, whatever the encoder's type says", async () => {
    sizes['ảnh.heic'] = { width: 4032, height: 3024 };
    sizes['không-đuôi'] = { width: 4032, height: 3024 };
    sizes['ảnh.jpeg'] = { width: 4032, height: 3024 };
    encoder.writes = 'image/jpeg; quality=82';

    const heic = await prepared(file('ảnh.heic', 'image/heic', 2000 * KB));
    expect([heic.name, heic.type]).toEqual(['ảnh.jpg', 'image/jpeg']);
    const bare = await prepared(file('không-đuôi', 'image/heif', 2000 * KB));
    expect([bare.name, bare.type]).toEqual(['không-đuôi.jpg', 'image/jpeg']);
    // A type given with parameters is the same type: the name stays.
    const jpegPhoto = await prepared(file('ảnh.jpeg', 'image/jpeg;charset=binary', 2000 * KB));
    expect([jpegPhoto.name, jpegPhoto.type]).toEqual(['ảnh.jpeg', 'image/jpeg']);

    encoder.writes = undefined;
    const webpPhoto = await prepared(file('ảnh.heic', 'image/heic', 2000 * KB), { type: 'image/webp' });
    expect([webpPhoto.name, webpPhoto.type]).toEqual(['ảnh.webp', 'image/webp']);
    // WebP keeps transparency: nothing painted under it.
    expect(painted.at(-1)?.filled).toBe(false);
  });

  it('keeps the original whenever the picture made again is no smaller, scaled or not, unless few browsers would show it', async () => {
    const small = file('nhỏ.jpg', 'image/jpeg', 500 * KB);
    sizes[small.name] = { width: 1600, height: 1200 };
    encoder.size = 600 * KB;
    expect(await prepareImage(small, undefined)).toBe(small);

    // Scaled, the same: however large its edge, the original goes.
    const large = file('lớn.jpg', 'image/jpeg', 500 * KB);
    sizes[large.name] = { width: 4000, height: 3000 };
    expect(await prepareImage(large, undefined)).toBe(large);
    // A screenshot over the edge, drawn again larger than it was written; or as large.
    const shot = file('màn-hình.png', 'image/png', 1800 * KB);
    sizes[shot.name] = { width: 3000, height: 2000 };
    encoder.size = 2400 * KB;
    expect(await prepareImage(shot, undefined)).toBe(shot);
    encoder.size = 1800 * KB;
    expect(await prepareImage(shot, undefined)).toBe(shot);

    // Smaller, it goes as made, its metadata left behind.
    encoder.size = 400 * KB;
    expect((await prepared(small)).size).toBe(400 * KB);
    expect((await prepared(shot)).size).toBe(400 * KB);

    // A HEIC photo few browsers would show goes as a JPEG all the same.
    const heic = file('ảnh.heic', 'image/heic', 500 * KB);
    sizes[heic.name] = { width: 1600, height: 1200 };
    encoder.size = 600 * KB;
    expect((await prepared(heic)).name).toBe('ảnh.jpg');
    expect(closed).toEqual([
      'nhỏ.jpg',
      'lớn.jpg',
      'màn-hình.png',
      'màn-hình.png',
      'nhỏ.jpg',
      'màn-hình.png',
      'ảnh.heic',
    ]);
  });

  it('encodes a lossless WebP picture again losslessly, and a lossy one at the policy quality', async () => {
    const lossless = picture(
      'nét.webp',
      'image/webp',
      webp(900 * KB, ['VP8X', new Array<number>(10).fill(0)], ['VP8L', []]),
    );
    const lossy = picture('mờ.webp', 'image/webp', webp(900 * KB, ['VP8 ', []]));
    sizes[lossless.name] = { width: 4096, height: 1024 };
    sizes[lossy.name] = { width: 4096, height: 1024 };

    await prepared(lossless);
    await prepared(lossy, { quality: 0.6 });

    expect(painted.map(({ encoded }) => encoded)).toEqual([
      { type: 'image/webp', quality: 1 },
      { type: 'image/webp', quality: 0.6 },
    ]);
  });

  it('leaves a PNG or a WebP picture that moves as it is, however large, and never decodes it', async () => {
    const moving = [
      picture('động.png', 'image/png', png(900 * KB, ['IHDR', 13], ['tEXt', 3], ['acTL', 8], ['fcTL', 26], ['IDAT'])),
      picture(
        'cờ.webp',
        'image/webp',
        animation(900 * KB, ['VP8X', [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]], ['ANIM', [0, 0, 0, 0, 0, 0]]),
      ),
      // An animation chunk with no flag; after a profile of odd length, padded.
      picture(
        'chạy.webp',
        'image/webp',
        animation(900 * KB, ['VP8X', new Array<number>(10).fill(0)], ['ICCP', [1, 2, 3]], ['ANIM', [0, 0, 0, 0, 0, 0]]),
      ),
    ];
    for (const one of moving) {
      sizes[one.name] = { width: 4096, height: 1024 };
      expect(await prepareImage(one, undefined), one.name).toBe(one);
    }
    expect(decoded).toEqual([]);
  });

  it('scales a PNG or a WebP picture that does not move: one with no animation before its picture', async () => {
    const still = [
      // An animation control chunk after the image data does not make it move.
      picture('tĩnh.png', 'image/png', png(900 * KB, ['IHDR', 13], ['IDAT'], ['acTL', 8])),
      picture('ảnh.webp', 'image/webp', webp(900 * KB, ['VP8X', [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]], ['VP8 ', [0, 0]])),
      picture('nét.webp', 'image/webp', webp(900 * KB, ['VP8L', [0, 0]], ['ANIM', [0, 0, 0, 0, 0, 0]], ['ANMF', []])),
      // Animation chunks in files that do not start as a PNG or a WebP does: never read.
      picture('giả.png', 'image/png', startingWith(png(900 * KB, ['acTL', 8], ['IDAT']), new Array<number>(8).fill(0))),
      picture(
        'giả.webp',
        'image/webp',
        startingWith(webp(900 * KB, ['ANIM', [0, 0, 0, 0, 0, 0]], ['ANMF', []]), ascii('RIFX')),
      ),
    ];
    for (const one of still) {
      sizes[one.name] = { width: 4096, height: 1024 };
      const ready = await prepared(one);
      expect([ready.name, ready.size]).toEqual([one.name, 300 * KB]);
    }
    expect(decoded.map((one) => one.name)).toEqual(['tĩnh.png', 'ảnh.webp', 'nét.webp', 'giả.png', 'giả.webp']);
  });

  it('scales a PNG or a WebP picture only when it is too large, and keeps its type and transparency', async () => {
    const shot = file('màn-hình.png', 'image/png', 900 * KB);
    sizes[shot.name] = { width: 1920, height: 1080 };
    expect(await prepareImage(shot, undefined)).toBe(shot);
    expect(painted).toEqual([]);
    expect(closed).toEqual(['màn-hình.png']);

    const wide = file('rộng.png', 'image/png', 900 * KB);
    sizes[wide.name] = { width: 4096, height: 1024 };
    const pngPicture = await prepared(wide);
    expect([pngPicture.name, pngPicture.type]).toEqual(['rộng.png', 'image/png']);
    expect(painted.at(-1)).toMatchObject({ width: 2048, height: 512, filled: false });

    const tall = file('cao.webp', 'image/webp', 900 * KB);
    sizes[tall.name] = { width: 1500, height: 3000 };
    const webpPicture = await prepared(tall, { type: 'image/jpeg' });
    expect([webpPicture.name, webpPicture.type]).toEqual(['cao.webp', 'image/webp']);
    expect(painted.at(-1)).toMatchObject({ width: 1024, height: 2048, filled: false });
  });

  it('sends the original when the picture cannot be decoded, drawn or encoded as asked', async () => {
    // Undecodable: a HEIC photo where the browser reads none.
    const heic = file('ảnh.heic', 'image/heic', 2000 * KB);
    expect(await prepareImage(heic, undefined)).toBe(heic);
    expect(decoded.map((one) => one.name)).toEqual(['ảnh.heic']);

    const photo = file('ảnh.jpg', 'image/jpeg', 2000 * KB);
    sizes[photo.name] = { width: 4000, height: 3000 };
    encoder.fails = true;
    expect(await prepareImage(photo, undefined)).toBe(photo);
    // A browser that writes no JPEG either: a PNG whatever it is asked.
    encoder.fails = false;
    encoder.writes = 'image/png';
    expect(await prepareImage(photo, { type: 'image/webp' })).toBe(photo);
    // No 2D drawing at all.
    encoder.writes = undefined;
    vi.spyOn(FakeOffscreenCanvas.prototype, 'getContext').mockReturnValue(null as never);
    expect(await prepareImage(photo, undefined)).toBe(photo);
    // The decoded picture let go each time.
    expect(closed).toEqual(['ảnh.jpg', 'ảnh.jpg', 'ảnh.jpg']);
  });

  it("sends a photo as a JPEG, at the policy's quality, where the browser cannot write the type the policy asks for", async () => {
    // An older Safari writes no WebP: asked for one, it writes a PNG.
    encoder.cannot = ['image/webp'];
    const photo = file('ảnh.heic', 'image/heic', 2000 * KB);
    sizes[photo.name] = { width: 4032, height: 3024 };

    const ready = await prepared(photo, { type: 'image/webp', quality: 0.7 });

    expect([ready.name, ready.type, ready.size]).toEqual(['ảnh.jpg', 'image/jpeg', 300 * KB]);
    expect(painted.map(({ encoded, filled }) => [encoded, filled])).toEqual([
      [{ type: 'image/webp', quality: 0.7 }, false],
      [{ type: 'image/jpeg', quality: 0.7 }, true],
    ]);
    expect(closed).toEqual(['ảnh.heic']);

    // A WebP picture keeps its type, or goes as it was: never a JPEG.
    const tall = file('cao.webp', 'image/webp', 900 * KB);
    sizes[tall.name] = { width: 1500, height: 3000 };
    expect(await prepareImage(tall, undefined)).toBe(tall);
    expect(painted).toHaveLength(3);
  });

  it("follows the host's policy, and the default for what it gives as nothing usable", async () => {
    const photo = file('ảnh.jpg', 'image/jpeg', 2000 * KB);
    sizes[photo.name] = { width: 4000, height: 3000 };

    await prepareImage(photo, { maxEdge: 1000, quality: 0.5 });
    expect(painted.at(-1)).toMatchObject({ width: 1000, height: 750, encoded: { type: 'image/jpeg', quality: 0.5 } });

    await prepareImage(photo, { maxEdge: -5, quality: 7, type: 'image/png' as 'image/jpeg' });
    expect(painted.at(-1)).toMatchObject({ width: 2048, height: 1536, encoded: { type: 'image/jpeg', quality: 0.82 } });
  });

  it('draws on a canvas made for it where there is no OffscreenCanvas', async () => {
    vi.stubGlobal('OffscreenCanvas', undefined);
    const canvases: Painted[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const canvas: Painted = { width: this.width, height: this.height, filled: false, drawn: null, encoded: null };
      canvases.push(canvas);

      return paint(canvas) as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type, quality) => {
      callback(encode(canvases.at(-1)!, type ?? '', quality as number | undefined));
    });
    const photo = file('ảnh.heic', 'image/heic', 2000 * KB);
    sizes[photo.name] = { width: 4032, height: 3024 };

    const ready = await prepared(photo);

    expect([ready.name, ready.type, ready.size]).toEqual(['ảnh.jpg', 'image/jpeg', 300 * KB]);
    expect(canvases).toEqual([
      {
        width: 2048,
        height: 1536,
        filled: true,
        drawn: { width: 2048, height: 1536 },
        encoded: { type: 'image/jpeg', quality: 0.82 },
      },
    ]);
    expect(document.querySelector('canvas')).toBeNull();
  });

  // With the policy on, no picture goes with where it was taken. Each of
  // these is built here with a GPS directory, its latitude and longitude
  // held apart from it, and the rest the fixtures say (testing/picture-
  // metadata.ts), and each of them, whichever way it goes, must hold none of
  // it anywhere: no GPS tag (0x8825) in either byte order, none of the exact
  // bytes of its latitude and longitude, no XMP `exif:GPS` (locationIn).
  describe('where a picture was taken', () => {
    /**
     * What `prepareImage` sends of `one`, and its bytes, which must hold
     * nothing of where it was taken: `one` is said first to hold `holds`.
     */
    async function sent(one: File, holds: readonly string[]): Promise<{ ready: File; bytes: Uint8Array }> {
      expect(locationIn(await bytesOf(one)), one.name).toEqual(expect.arrayContaining([...holds]));
      const ready = await prepared(one);
      const bytes = await bytesOf(ready);
      expect(locationIn(bytes), one.name).toEqual([]);

      return { ready, bytes };
    }

    it('takes it out of a JPEG under 100 KB in place, its Orientation kept, never decoding it', async () => {
      const small = picture(
        'nhỏ.jpg',
        'image/jpeg',
        jpeg([exifSegment(gpsExif('II', { thumbnail: true })), xmpSegment(), segment(0xed, PHOTOSHOP)], {
          entropy: 8 * KB,
        }),
      );
      sizes[small.name] = { width: 1600, height: 1200 };
      expect(small.size).toBeLessThan(SMALL_IMAGE_SIZE);

      const { bytes } = await sent(small, [
        'the GPS tag, low byte first',
        'the latitude (II)',
        'the longitude (II)',
        'exif:GPS',
        'Photoshop 3.0',
        "the place's name",
      ]);

      expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);
      expect([decoded, painted]).toEqual([[], []]);
    });

    it('takes it out of a JPEG over 100 KB that went as it was, larger encoded again, with the pictures after its first', async () => {
      const second = jpeg([exifSegment(gpsExif('II'))]);
      const photo = picture(
        'lớn.jpg',
        'image/jpeg',
        jpeg([exifSegment(gpsExif('MM')), MPF_SEGMENT], { entropy: 300 * KB, after: second }),
      );
      sizes[photo.name] = { width: 1600, height: 1200 };
      encoder.size = photo.size + KB;

      const { bytes } = await sent(photo, [
        'the GPS tag, high byte first',
        'the latitude (MM)',
        'the longitude (MM)',
        'the latitude (II)',
      ]);

      // The original, cleaned: decoded and encoded once, which came out larger.
      expect([decoded.length, painted.length]).toEqual([1, 1]);
      expect(bytes.length).toBe(photo.size - second.length - MPF_SEGMENT.length);
      expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);

      // Encoded again and smaller, it goes as made, with none of its metadata.
      encoder.size = 200 * KB;
      expect((await sent(photo, [])).bytes.length).toBe(200 * KB);
    });

    it('takes it out of a PNG in place, each checksum right: one that needs no scaling, and one that moves', async () => {
      const exif = gpsExif('MM');
      const still = picture(
        'màn-hình.png',
        'image/png',
        pngWith(
          [
            chunk('eXIf', exif),
            XMP_CHUNK,
            textChunk('Raw profile type iptc', rawProfile('iptc', ascii(PLACE))),
            textChunk('Comment', 'Made on this page.'),
          ],
          { size: 150 * KB },
        ),
      );
      const moving = picture(
        'động.png',
        'image/png',
        pngWith([chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0]), chunk('eXIf', gpsExif('II'))], { size: 150 * KB }),
      );
      sizes[still.name] = { width: 1200, height: 800 };
      sizes[moving.name] = { width: 1200, height: 800 };

      for (const [one, holds] of [
        [still, ['the latitude (MM)', 'exif:GPS', 'a raw profile']],
        [moving, ['the latitude (II)', 'the longitude (II)']],
      ] as const) {
        const { bytes } = await sent(one, holds);

        expect(pngChecksumsHold(bytes), one.name).toBe(true);
        // Its Orientation, in the eXIf chunk's TIFF structure, just after its name.
        expect(shortField(bytes, indexOf(bytes, ascii('eXIf')) + 4, 0x0112), one.name).toBe(6);
      }
      // The still one decoded, to know it needs no scaling; the moving one never; neither encoded.
      expect([decoded.map((one) => one.name), painted]).toEqual([['màn-hình.png'], []]);
    });

    it('takes it out of a WebP in place, its RIFF size right: its EXIF, its XMP with its flag, and one that moves', async () => {
      const exif = picture(
        'exif.webp',
        'image/webp',
        webpWith([riffChunk('EXIF', gpsExif('II'))], { flags: 0x08, size: 150 * KB }),
      );
      const xmp = picture(
        'xmp.webp',
        'image/webp',
        webpWith([riffChunk('XMP ', XMP_PACKET)], { flags: 0x04, size: 150 * KB }),
      );
      const moving = picture(
        'cờ.webp',
        'image/webp',
        webpWith([riffChunk('ANIM', [0, 0, 0, 0, 0, 0]), riffChunk('EXIF', [...ascii('Exif\0\0'), ...gpsExif('MM')])], {
          flags: 0x0a,
          size: 150 * KB,
        }),
      );
      for (const one of [exif, xmp, moving]) {
        sizes[one.name] = { width: 1200, height: 800 };
      }

      for (const [one, holds, flags] of [
        [exif, ['the latitude (II)', 'the longitude (II)'], 0x08],
        [xmp, ['exif:GPS', "the place's name"], 0],
        [moving, ['the latitude (MM)', 'the longitude (MM)'], 0x0a],
      ] as const) {
        const { bytes } = await sent(one, holds);

        expect(webpChunks(bytes).riff, one.name).toBe(bytes.length - 8);
        expect((bytes[20] ?? 0) & 0x0e, one.name).toBe(flags);
      }
      expect(painted).toEqual([]);
    });

    it("takes it out of a HEIC photo that came with no type, which the browser can't decode, in place, as an image/heic", async () => {
      const exif = gpsExif('II', { thumbnail: true });
      const photo = picture(
        'IMG_0004.HEIC',
        '',
        heic(exif, { split: 10 + nextDirectory(exif) - 4, base: true, xmpInIdat: true, size: 300 * KB }),
      );

      const { ready, bytes } = await sent(photo, ['the latitude (II)', 'the longitude (II)', 'exif:GPS']);

      // Tried, and the browser could not decode it: in place, its boxes say where everything is.
      expect(decoded.map((one) => one.name)).toEqual(['IMG_0004.HEIC']);
      expect([ready.name, ready.type, bytes.length]).toEqual(['IMG_0004.HEIC', 'image/heic', photo.size]);
      expect(shortField(bytes, exifAt(bytes), 0x0112)).toBe(6);
    });

    it('takes it out of the original that goes when anything on the way throws', async () => {
      const photo = picture('lỗi.jpg', 'image/jpeg', jpeg([exifSegment(gpsExif('II'))], { entropy: 300 * KB }));
      // A picture decoded with a size that cannot be read.
      vi.stubGlobal('createImageBitmap', async () => ({
        get width(): number {
          throw new Error('The picture went away.');
        },
        height: 3000,
        close: () => undefined,
      }));

      const { ready } = await sent(photo, ['the GPS tag, low byte first', 'the latitude (II)', 'the longitude (II)']);

      expect([ready.name, ready.type, ready.size]).toEqual(['lỗi.jpg', 'image/jpeg', photo.size]);
    });

    it('fails closed on a container it cannot read that shows where it was taken: encoded again, even larger or moving, or refused', async () => {
      // IFD0 said to be far outside the structure: an Exif it cannot read.
      const outside = tiff('MM', { fields: [[0x0112, 3, [6]]] });
      outside.splice(4, 4, 0x7f, 0, 0, 0);
      const broken = picture('hỏng.jpg', 'image/jpeg', jpeg([segment(0xe1, [...ascii('Exif\0\0'), ...outside])]));
      // An eXIf chunk whose TIFF structure has no byte order, in a PNG that moves.
      const moving = picture(
        'hỏng.png',
        'image/png',
        pngWith([chunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0]), chunk('eXIf', [...ascii('XX'), ...gpsExif('II').slice(2)])], {
          size: 150 * KB,
        }),
      );
      sizes[broken.name] = { width: 1600, height: 1200 };
      sizes[moving.name] = { width: 1600, height: 1200 };
      encoder.size = 300 * KB;

      // Where the browser can decode it: encoded again, as a photo is, or in its own type.
      const photo = await prepared(broken);
      expect([photo.name, photo.type, photo.size]).toEqual(['hỏng.jpg', 'image/jpeg', 300 * KB]);
      const frame = await prepared(moving);
      expect([frame.name, frame.type, frame.size]).toEqual(['hỏng.png', 'image/png', 300 * KB]);
      expect(painted.map(({ encoded }) => encoded?.type)).toEqual(['image/jpeg', 'image/png']);

      // Where it cannot: refused, never sent; or sent as it was, if the host says so.
      const heicPhoto = picture('lạ.heic', '', heic(gpsExif('MM'), { method: 2, size: 300 * KB }));
      await expect(prepareImage(heicPhoto, undefined)).resolves.toBeNull();
      await expect(prepareImage(heicPhoto, { unreadable: 'send' })).resolves.toBe(heicPhoto);
      await expect(prepareImage(broken, { unreadable: 'send' })).resolves.toBe(broken);
    });

    it('only cleans a picture sent as a file, of the type its bytes say, never making it smaller', async () => {
      // As pictures, each would be scaled down and encoded again: a large
      // photo, a large screenshot, and a photo with no type or extension.
      const photo = picture(
        'lớn.jpg',
        'image/jpeg',
        jpeg([exifSegment(gpsExif('II')), xmpSegment()], { entropy: 300 * KB }),
      );
      const screenshot = picture('màn-hình.png', 'image/png', pngWith([XMP_CHUNK], { size: 300 * KB }));
      const scan = picture('scan', '', jpeg([exifSegment(gpsExif('MM'))], { entropy: 300 * KB }));
      const cleaned: (string | number)[][] = [];
      for (const [one, type, holds] of [
        [photo, 'image/jpeg', ['the GPS tag, low byte first', 'exif:GPS']],
        [screenshot, 'image/png', ['exif:GPS']],
        [scan, 'image/jpeg', ['the GPS tag, high byte first']],
      ] as const) {
        sizes[one.name] = { width: 8000, height: 6000 };
        expect(locationIn(await bytesOf(one)), one.name).toEqual(expect.arrayContaining([...holds]));
        expect(canPrepare(one, undefined, type), one.name).toBe(true);
        const ready = await prepareImage(one, undefined, { type, shrink: false });
        expect(ready, one.name).not.toBeNull();
        expect(locationIn(await bytesOf(ready!)), one.name).toEqual([]);
        cleaned.push([ready!.name, ready!.type, one.size - ready!.size]);
      }

      // In place, under the same name and type, the XMP left behind making two of them smaller; never decoded.
      expect(cleaned).toEqual([
        ['lớn.jpg', 'image/jpeg', xmpSegment().length],
        ['màn-hình.png', 'image/png', XMP_CHUNK.length],
        ['scan', '', 0],
      ]);
      expect([decoded, painted]).toEqual([[], []]);
    });

    it('fails closed on a picture sent as a file as on any other, encoded again at its own size, or refused', async () => {
      // IFD0 said to be far outside the structure: an Exif it cannot read.
      const outside = tiff('MM', { fields: [[0x0112, 3, [6]]] });
      outside.splice(4, 4, 0x7f, 0, 0, 0);
      const broken = picture('hỏng', '', jpeg([segment(0xe1, [...ascii('Exif\0\0'), ...outside])]));
      sizes[broken.name] = { width: 8000, height: 6000 };
      encoder.size = 300 * KB;

      const again = await prepareImage(broken, undefined, { type: 'image/jpeg', shrink: false });
      expect([again?.name, again?.type, again?.size]).toEqual(['hỏng.jpg', 'image/jpeg', 300 * KB]);
      expect(painted).toEqual([
        {
          width: 8000,
          height: 6000,
          filled: true,
          drawn: { width: 8000, height: 6000 },
          encoded: { type: 'image/jpeg', quality: 0.82 },
        },
      ]);

      // Where the browser cannot decode it: refused; sent as it was if the host says so.
      const heicPhoto = picture('lạ.hif', '', heic(gpsExif('MM'), { method: 2, size: 300 * KB }));
      await expect(prepareImage(heicPhoto, undefined, { type: 'image/heic', shrink: false })).resolves.toBeNull();
      await expect(
        prepareImage(heicPhoto, { unreadable: 'send' }, { type: 'image/heic', shrink: false }),
      ).resolves.toBe(heicPhoto);
      // And none of it with the policy off, nor for what its bytes say is no picture.
      expect(canPrepare(heicPhoto, false, 'image/heic')).toBe(false);
      await expect(prepareImage(heicPhoto, false, { type: 'image/heic', shrink: false })).resolves.toBe(heicPhoto);
      expect(canPrepare(broken, undefined, '')).toBe(false);
      await expect(prepareImage(broken, undefined, { type: '', shrink: false })).resolves.toBe(broken);
    });
  });
});
