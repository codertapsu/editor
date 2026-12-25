import type { LinkPreview, LinkPreviews } from './models/link-preview.model.js';
import { ASKED_AT_ONCE, awaitPreview, knownPreview, RETRY_AFTER } from './link-previews.js';

interface Asked {
  url: string;
  signal: AbortSignal;
  answer: (preview: unknown) => void;
  fail: () => void;
}

describe('what pages say of themselves', () => {
  let asked: Asked[];
  let ask: LinkPreviews;

  /** Lets a question go out, and an answer come back. */
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const told: (LinkPreview | null)[] = [];
  const listen = (preview: LinkPreview | null) => void told.push(preview);
  const bare = { description: null, siteName: null, picture: null };

  beforeEach(() => {
    vi.useFakeTimers();
    asked = [];
    told.length = 0;
    // One of its own for each test: what it said is kept by it.
    ask = (url, { signal }) =>
      new Promise((answer, reject) => {
        asked.push({
          url,
          signal,
          answer: (preview) => answer(preview as LinkPreview),
          fail: () => reject(new Error()),
        });
      });
  });
  afterEach(() => vi.useRealTimers());

  it('is asked once for an address, by whoever wants it, and known from then on', async () => {
    awaitPreview(ask, 'https://a.example/', listen);
    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    expect(asked.map(({ url }) => url)).toEqual(['https://a.example/']);
    expect(knownPreview(ask, 'https://a.example/')).toBeUndefined();

    asked[0].answer({ title: 'A' });
    await settle();
    expect(told).toEqual([
      { title: 'A', ...bare },
      { title: 'A', ...bare },
    ]);
    expect(knownPreview(ask, 'https://a.example/')).toEqual({ title: 'A', ...bare });
    awaitPreview(ask, 'https://a.example/', listen);
    expect(told).toHaveLength(3);
    expect(asked).toHaveLength(1);
  });

  it('is asked a few at a time, in order', async () => {
    const urls = Array.from({ length: ASKED_AT_ONCE + 2 }, (_, at) => `https://${at}.example/`);
    urls.forEach((url) => awaitPreview(ask, url, listen));
    await settle();
    expect(asked.map(({ url }) => url)).toEqual(urls.slice(0, ASKED_AT_ONCE));

    asked[1].answer(null);
    asked[2].fail();
    await settle();
    expect(asked.map(({ url }) => url)).toEqual(urls);
  });

  it('is nothing where the page says nothing, and is not asked again', async () => {
    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    asked[0].answer(null);
    await settle();
    vi.advanceTimersByTime(RETRY_AFTER * 2);
    awaitPreview(ask, 'https://a.example/', listen);

    expect(told).toEqual([null, null]);
    expect(asked).toHaveLength(1);
  });

  it('is asked again, after a call that failed, a minute later and no sooner', async () => {
    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    asked[0].fail();
    await settle();
    expect(told).toEqual([null]);
    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    expect(told).toEqual([null, null]);
    expect(asked).toHaveLength(1);

    vi.advanceTimersByTime(RETRY_AFTER);
    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    asked[1].answer({ title: 'A' });
    await settle();
    expect(told.at(-1)).toEqual({ title: 'A', ...bare });
  });

  it('counts a host that throws as a call that failed', async () => {
    awaitPreview(
      () => {
        throw new Error('no');
      },
      'https://a.example/',
      listen,
    );
    await settle();

    expect(told).toEqual([null]);
  });

  it('is called off once nobody waits, and asked anew by the next who does', async () => {
    const first = awaitPreview(ask, 'https://a.example/', listen);
    const second = awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    first();
    expect(asked[0].signal.aborted).toBe(false);
    second();
    expect(asked[0].signal.aborted).toBe(true);

    awaitPreview(ask, 'https://a.example/', listen);
    await settle();
    expect(asked).toHaveLength(2);
    asked[0].answer({ title: 'Too late' });
    await settle();
    expect(told).toEqual([]);
    asked[1].answer({ title: 'A' });
    await settle();
    expect(told).toEqual([{ title: 'A', ...bare }]);
  });

  it('is never asked for one given up while it waited its turn', async () => {
    Array.from({ length: ASKED_AT_ONCE }, (_, at) => awaitPreview(ask, `https://${at}.example/`, listen));
    awaitPreview(ask, 'https://late.example/', listen)();
    await settle();
    asked[0].answer(null);
    await settle();

    expect(asked.map(({ url }) => url)).not.toContain('https://late.example/');
  });

  it('is read as anything it may be: a title on one line, not endless, and a picture from the web alone', async () => {
    const answers: [unknown, LinkPreview | null][] = [
      ['a title', null],
      [{ title: ' \n ' }, null],
      [{ title: 7 }, null],
      [
        { title: ' Bảng  giá\nmới ', description: 'x'.repeat(400), siteName: ' ', picture: 'javascript:alert(1)' },
        { title: 'Bảng giá mới', description: `${'x'.repeat(299)}…`, siteName: null, picture: null },
      ],
      [
        { title: 'A', siteName: 'Báo', picture: 'https://cdn.example/a.webp' },
        { title: 'A', description: null, siteName: 'Báo', picture: 'https://cdn.example/a.webp' },
      ],
      [
        { title: 'A', picture: 'not an address' },
        { title: 'A', ...bare },
      ],
      // Nothing that turns the direction of the words after it.
      [
        { title: '\u202eknaB', siteName: 'moc.\u2067knab\u200f' },
        { title: 'knaB', ...bare, siteName: 'moc.knab' },
      ],
    ];
    for (const [index, [answer, preview]] of answers.entries()) {
      awaitPreview(ask, `https://${index}.example/`, listen);
      await settle();
      asked[index].answer(answer);
      await settle();
      expect(told[index]).toEqual(preview);
    }
  });
});
