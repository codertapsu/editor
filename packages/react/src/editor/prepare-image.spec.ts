import { canPrepare, prepareImage, SMALL_IMAGE_SIZE } from './prepare-image.js';

const KB = 1024;

/** A file of `size` bytes, which start with `head` when given (the rest are zero). */
const file = (name: string, type: string, size: number, head: readonly number[] = []): File => {
  const bytes = new Uint8Array(size);
  bytes.set(head);

  return new File([bytes], name, { type, lastModified: 1_700_000_000_000 });
};

/** The bytes of `value`, a character each: a chunk's name, a signature. */
const ascii = (value: string): number[] => Array.from(value, (character) => character.charCodeAt(0));
/** `value` in four bytes, the high byte first (PNG), or the low byte first (WebP). */
const highFirst = (value: number): number[] => [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff);
const lowFirst = (value: number): number[] => highFirst(value).reverse();

/** The start of a PNG: its signature, then each chunk by its name, with `size` bytes of data and a checksum. */
const png = (...chunks: [name: string, size: number][]): number[] => [
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  ...chunks.flatMap(([name, size]) => [...highFirst(size), ...ascii(name), ...new Array<number>(size + 4).fill(0)]),
];

/** The start of a WebP: its RIFF header, then each chunk by its name, with its data, padded to an even length. */
const webp = (...chunks: [name: string, data: number[]][]): number[] => [
  ...ascii('RIFF'),
  ...lowFirst(0),
  ...ascii('WEBP'),
  ...chunks.flatMap(([name, data]) => [
    ...ascii(name),
    ...lowFirst(data.length),
    ...data,
    ...(data.length % 2 === 1 ? [0] : []),
  ]),
];

/** A JPEG segment: its marker, its length (which counts itself), and its data. */
const segment = (marker: number, data: number[]): number[] => [
  0xff,
  marker,
  ((data.length + 2) >>> 8) & 0xff,
  (data.length + 2) & 0xff,
  ...data,
];
/** The start of a JPEG: its first marker (SOI), then `parts`, segments or bytes. */
const jpeg = (...parts: number[][]): number[] => [0xff, 0xd8, ...parts.flat()];
const JFIF = segment(0xe0, [...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...ascii('Exif'), 0, 0, ...ascii('MM'), 0, 42, 0, 0, 0, 8]);
const XMP = segment(0xe1, [...ascii('http://ns.adobe.com/xap/1.0/'), 0, ...ascii('<x:xmpmeta/>')]);
const SOS = segment(0xda, [1, 1, 0, 0, 63, 0]);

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

    const ready = await prepareImage(photo, undefined);

    expect([ready.name, ready.type, ready.size]).toEqual(['IMG_0001.jpg', 'image/jpeg', 300 * KB]);
    expect(painted.at(-1)).toMatchObject({ width: 2048, height: 1536, filled: true });
  });

  it('leaves a GIF, an SVG, a small picture, and any picture with the policy off as they are, unread', async () => {
    const untouched = [
      file('quay.gif', 'image/gif', 3000 * KB),
      file('logo.svg', 'image/svg+xml', 400 * KB),
      file('nhỏ.jpg', 'image/jpeg', SMALL_IMAGE_SIZE - 1),
      file('tài-liệu.pdf', 'application/pdf', 3000 * KB),
    ];
    for (const one of untouched) {
      sizes[one.name] = { width: 4000, height: 3000 };
      expect([one.name, canPrepare(one, undefined)]).toEqual([one.name, false]);
      expect(await prepareImage(one, undefined)).toBe(one);
    }
    const photo = file('ảnh.jpg', 'image/jpeg', 3000 * KB);
    sizes[photo.name] = { width: 4000, height: 3000 };
    expect(canPrepare(photo, false)).toBe(false);
    expect(await prepareImage(photo, false)).toBe(photo);

    expect(decoded).toEqual([]);
    expect(painted).toEqual([]);
  });

  it('scales a large photo down to 2048 on its long edge, the right way up, as a JPEG at 0.82 on white', async () => {
    const photo = file('IMG_0001.JPG', 'image/jpeg', 3000 * KB);
    sizes[photo.name] = { width: 3024, height: 4032 };

    const ready = await prepareImage(photo, undefined);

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

    const heic = await prepareImage(file('ảnh.heic', 'image/heic', 2000 * KB), undefined);
    expect([heic.name, heic.type]).toEqual(['ảnh.jpg', 'image/jpeg']);
    const bare = await prepareImage(file('không-đuôi', 'image/heif', 2000 * KB), undefined);
    expect([bare.name, bare.type]).toEqual(['không-đuôi.jpg', 'image/jpeg']);
    // A type given with parameters is the same type: the name stays.
    const jpeg = await prepareImage(file('ảnh.jpeg', 'image/jpeg;charset=binary', 2000 * KB), undefined);
    expect([jpeg.name, jpeg.type]).toEqual(['ảnh.jpeg', 'image/jpeg']);

    encoder.writes = undefined;
    const webp = await prepareImage(file('ảnh.heic', 'image/heic', 2000 * KB), { type: 'image/webp' });
    expect([webp.name, webp.type]).toEqual(['ảnh.webp', 'image/webp']);
    // WebP keeps transparency: nothing painted under it.
    expect(painted.at(-1)?.filled).toBe(false);
  });

  it('keeps the original photo when encoding it again made it larger and it needed no scaling', async () => {
    const small = file('nhỏ.jpg', 'image/jpeg', 500 * KB);
    sizes[small.name] = { width: 1600, height: 1200 };
    encoder.size = 600 * KB;
    expect(await prepareImage(small, undefined)).toBe(small);

    // Scaled, it goes as it was made, however large.
    const large = file('lớn.jpg', 'image/jpeg', 500 * KB);
    sizes[large.name] = { width: 4000, height: 3000 };
    expect((await prepareImage(large, undefined)).size).toBe(600 * KB);

    // Smaller, it goes as made, its metadata left behind.
    encoder.size = 400 * KB;
    expect((await prepareImage(small, undefined)).size).toBe(400 * KB);

    // A HEIC photo few browsers would show goes as a JPEG all the same.
    const heic = file('ảnh.heic', 'image/heic', 500 * KB);
    sizes[heic.name] = { width: 1600, height: 1200 };
    encoder.size = 600 * KB;
    expect((await prepareImage(heic, undefined)).name).toBe('ảnh.jpg');
    expect(closed).toEqual(['nhỏ.jpg', 'lớn.jpg', 'nhỏ.jpg', 'ảnh.heic']);
  });

  it('sends a JPEG that carries Exif encoded again though that made it larger, so where it was taken stays here', async () => {
    encoder.size = 600 * KB;
    const exif = file('ảnh.jpg', 'image/jpeg', 500 * KB, jpeg(JFIF, EXIF, SOS));
    // Its Exif after a byte that fills the space before its marker, as a JPEG may have.
    const filled = file('đầy.jpg', 'image/jpeg', 500 * KB, jpeg(JFIF, [0xff], EXIF, SOS));
    // Its Exif after a marker that stands alone (a restart marker), with no length.
    const restarted = file('lại.jpg', 'image/jpeg', 500 * KB, jpeg([0xff, 0xd0], EXIF, SOS));
    for (const photo of [exif, filled, restarted]) {
      sizes[photo.name] = { width: 1600, height: 1200 };

      const ready = await prepareImage(photo, undefined);

      expect([ready.name, ready.type, ready.size]).toEqual([photo.name, 'image/jpeg', 600 * KB]);
    }
  });

  it('keeps the original of a JPEG with no Exif before its picture: none at all, other metadata, or Exif-like bytes after', async () => {
    encoder.size = 600 * KB;
    const photos = [
      file('trống.jpg', 'image/jpeg', 500 * KB),
      file('xmp.jpg', 'image/jpeg', 500 * KB, jpeg(JFIF, XMP, SOS)),
      // Bytes that read as Exif, but in the picture's data: after SOS.
      file('sau.jpg', 'image/jpeg', 500 * KB, jpeg(JFIF, SOS, EXIF)),
      // Bytes that read as Exif, in a file that does not start as a JPEG does.
      file('lạ.jpg', 'image/jpeg', 500 * KB, [0, 0, ...EXIF, ...SOS]),
    ];
    for (const photo of photos) {
      sizes[photo.name] = { width: 1600, height: 1200 };
      expect(await prepareImage(photo, undefined), photo.name).toBe(photo);
    }
  });

  it('leaves a PNG or a WebP picture that moves as it is, however large, and never decodes it', async () => {
    const moving = [
      file('động.png', 'image/png', 900 * KB, png(['IHDR', 13], ['tEXt', 3], ['acTL', 8], ['fcTL', 26], ['IDAT', 64])),
      file(
        'cờ.webp',
        'image/webp',
        900 * KB,
        webp(['VP8X', [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0]], ['ANIM', [0, 0, 0, 0, 0, 0]]),
      ),
      // An animation chunk with no flag; after a profile of odd length, padded.
      file(
        'chạy.webp',
        'image/webp',
        900 * KB,
        webp(['VP8X', new Array<number>(10).fill(0)], ['ICCP', [1, 2, 3]], ['ANIM', [0, 0, 0, 0, 0, 0]]),
      ),
    ];
    for (const picture of moving) {
      sizes[picture.name] = { width: 4096, height: 1024 };
      expect(await prepareImage(picture, undefined), picture.name).toBe(picture);
    }
    expect(decoded).toEqual([]);
  });

  it('scales a PNG or a WebP picture that does not move: one with no animation before its picture', async () => {
    const still = [
      // An animation control chunk after the image data does not make it move.
      file('tĩnh.png', 'image/png', 900 * KB, png(['IHDR', 13], ['IDAT', 64], ['acTL', 8])),
      file('ảnh.webp', 'image/webp', 900 * KB, webp(['VP8X', [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]], ['VP8 ', [0, 0]])),
      file('nét.webp', 'image/webp', 900 * KB, webp(['VP8L', [0, 0]], ['ANIM', [0, 0, 0, 0, 0, 0]])),
      // Animation chunks in files that do not start as a PNG or a WebP does: never read.
      file('giả.png', 'image/png', 900 * KB, [...new Array<number>(8).fill(0), ...png(['acTL', 8]).slice(8)]),
      file('giả.webp', 'image/webp', 900 * KB, [...ascii('RIFX'), ...webp(['ANIM', [0, 0, 0, 0, 0, 0]]).slice(4)]),
    ];
    for (const picture of still) {
      sizes[picture.name] = { width: 4096, height: 1024 };
      const ready = await prepareImage(picture, undefined);
      expect([ready.name, ready.size]).toEqual([picture.name, 300 * KB]);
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
    const png = await prepareImage(wide, undefined);
    expect([png.name, png.type]).toEqual(['rộng.png', 'image/png']);
    expect(painted.at(-1)).toMatchObject({ width: 2048, height: 512, filled: false });

    const tall = file('cao.webp', 'image/webp', 900 * KB);
    sizes[tall.name] = { width: 1500, height: 3000 };
    const webp = await prepareImage(tall, { type: 'image/jpeg' });
    expect([webp.name, webp.type]).toEqual(['cao.webp', 'image/webp']);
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

    const ready = await prepareImage(photo, { type: 'image/webp', quality: 0.7 });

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

    const ready = await prepareImage(photo, undefined);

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
});
