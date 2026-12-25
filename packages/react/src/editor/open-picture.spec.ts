import { openPicture, savePicture } from './open-picture.js';
import { UNTOUCHED } from './picture-edit.js';

// Decoding and painting take a browser (apps/e2e): here is what is asked of it, and what is made of its answers.
describe('a stored picture', () => {
  const freed: string[] = [];
  let decode: () => Promise<void>;
  let fetched: [string, RequestInit | undefined][];
  let answer: Pick<Response, 'blob' | 'ok' | 'status'>;

  const answers = (type: string) => ({
    ok: true,
    status: 200,
    blob: () => Promise.resolve(new Blob(['bytes'], { type })),
  });

  beforeEach(() => {
    freed.length = 0;
    fetched = [];
    decode = () => Promise.resolve();
    answer = answers('image/jpeg; charset=binary');
    vi.stubGlobal(
      'fetch',
      vi.fn((src: string, init?: RequestInit) => {
        fetched.push([src, init]);
        return Promise.resolve(answer);
      }),
    );
    URL.createObjectURL = () => 'blob:one';
    URL.revokeObjectURL = (address) => void freed.push(address);
    HTMLImageElement.prototype.decode = () => decode();
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(200);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
  });

  const open = (signal = new AbortController().signal) => openPicture('https://cdn.example.com/a.jpg', signal);

  it('is loaded anew, not from what a plain picture left behind, and let go of when told', async () => {
    const opened = await open();

    expect(fetched[0]?.[1]).toMatchObject({ cache: 'reload', credentials: 'same-origin' });
    expect([opened.width, opened.height, opened.type]).toEqual([400, 200, 'image/jpeg']);
    expect(freed).toEqual([]);
    opened.close();
    expect(freed).toEqual(['blob:one']);
  });

  it('is refused where there is none, where it cannot be shown, and where nobody waits for it any more', async () => {
    answer = { ...answers('text/plain'), ok: false, status: 404 };
    await expect(open()).rejects.toThrow('404');

    answer = answers('image/jpeg');
    decode = () => Promise.reject(new DOMException('no picture', 'EncodingError'));
    await expect(open()).rejects.toThrow('no picture');
    expect(freed).toEqual(['blob:one']);

    const controller = new AbortController();
    decode = () => Promise.resolve(controller.abort());
    await expect(open(controller.signal)).rejects.toThrow();
    expect(freed).toHaveLength(2);
  });

  describe('as it is saved', () => {
    let made: { width: number; height: number; type: string } | null;
    /** How well what is painted covers what is under it, 0 to 255. */
    let covers: number;

    beforeEach(() => {
      made = null;
      covers = 255;
      const context = new Proxy(
        { getImageData: () => ({ data: new Uint8ClampedArray(64 * 64 * 4).fill(covers) }) },
        { get: (target, name) => Reflect.get(target, name) ?? (() => undefined), set: () => true },
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
        this: HTMLCanvasElement,
        done,
        type = 'image/png',
      ) {
        made = { width: this.width, height: this.height, type };
        done(new Blob(['made'], { type }));
      });
    });

    const save = (type: string, policy?: Parameters<typeof savePicture>[2], size = { width: 6000, height: 3000 }) =>
      savePicture({ image: new Image(), ...size, type, close: () => undefined }, UNTOUCHED, policy);

    it('is a JPEG where it was a photo, and a PNG where it was one, or can be seen through', async () => {
      const photo = await save('image/jpeg');
      expect([photo.name, photo.type]).toEqual(['picture.jpg', 'image/jpeg']);
      expect((await save('image/png')).name).toBe('picture.png');
      expect((await save('image/webp')).type).toBe('image/jpeg');
      covers = 0;
      expect((await save('image/webp')).type).toBe('image/png');
      // One can never see through a photo: not looked for.
      expect((await save('image/jpeg')).type).toBe('image/jpeg');
    });

    it('is as large as the page keeps pictures, and never larger than a phone can paint', async () => {
      await save('image/jpeg');
      expect(made).toMatchObject({ width: 2048, height: 1024 });
      await save('image/jpeg', { maxEdge: 1000 });
      expect(made).toMatchObject({ width: 1000, height: 500 });
      await save('image/jpeg', { maxEdge: 9000 });
      expect(made).toMatchObject({ width: 4096, height: 2048 });
      await save('image/jpeg', false);
      expect(made).toMatchObject({ width: 4096, height: 2048 });
      await save('image/jpeg', false, { width: 40, height: 20 });
      expect(made).toMatchObject({ width: 40, height: 20 });
    });

    it('is refused where the browser writes none', async () => {
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(null));
      await expect(save('image/jpeg')).rejects.toThrow('wrote no picture');
    });
  });
});
