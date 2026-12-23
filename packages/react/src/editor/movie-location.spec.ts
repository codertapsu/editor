import { ascii, box, bytesOf, indexOf, XMP_PACKET } from '@testing/picture-metadata';

import { movieWithoutLocation } from './movie-location.js';

const PLACE = '+10.7769+106.7009/';
const zeros = (length: number): number[] => new Array<number>(length).fill(0);
const number = (value: number): number[] => [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff);
/** A box with a version and flags before its contents, as a table has. */
const table = (type: string, ...values: number[]): number[] => box(type, [...zeros(4), ...values.flatMap(number)]);
/** A box whose size is written in eight bytes, as one past 4 GB is. */
const wide = (type: string, contents: readonly number[]): number[] => [
  ...number(1),
  ...ascii(type),
  ...number(0),
  ...number(contents.length + 16),
  ...contents,
];
const FTYP = box('ftyp', [...ascii('isom'), ...zeros(4), ...ascii('isommp42')]);
const MVHD = box('mvhd', zeros(100));

/** What a track of `kind` is made of besides its samples' places. */
interface Track {
  kind: string;
  /** Its samples, chunk by chunk, each a list of bytes. */
  chunks: number[][][];
  /** Where each chunk starts is written in eight bytes. */
  far?: boolean;
  /** Boxes put in the track, and in its media, besides those it needs. */
  extra?: number[];
  inMedia?: number[];
}

/** A track's box, its chunks at `places` in the file. */
function track({ kind, chunks, far = false, extra = [], inMedia = [] }: Track, places: readonly number[]): number[] {
  const samples = chunks.flat();
  const same = samples.every((sample) => sample.length === samples[0]?.length);
  // An entry where the number of samples in a chunk changes.
  const spans = chunks.flatMap((chunk, index) =>
    chunk.length === chunks[index - 1]?.length ? [] : [[index + 1, chunk.length, 1]],
  );

  return box('trak', [
    ...box('tkhd', zeros(84)),
    ...box('mdia', [
      ...box('mdhd', zeros(24)),
      ...box('hdlr', [...zeros(8), ...ascii(kind), ...zeros(12), ...ascii('a name\0')]),
      ...box('minf', [
        ...box('dinf', []),
        ...box('stbl', [
          ...table('stsd', 0),
          ...(same
            ? table('stsz', samples[0]?.length ?? 0, samples.length)
            : table('stsz', 0, samples.length, ...samples.map((sample) => sample.length))),
          ...table('stsc', spans.length, ...spans.flat()),
          ...(far
            ? table('co64', places.length, ...places.flatMap((place) => [0, place]))
            : table('stco', places.length, ...places)),
        ]),
      ]),
      ...inMedia,
    ]),
    ...extra,
  ]);
}

/** A movie: its index first or last, its tracks' chunks one after another in its sample data, and where each is. */
function movie(
  tracks: readonly Track[],
  {
    inMovie = [],
    before = [],
    after = [],
    indexFirst = false,
  }: Partial<Record<'inMovie' | 'before' | 'after', number[]>> & { indexFirst?: boolean } = {},
): { bytes: Uint8Array<ArrayBuffer>; places: number[][] } {
  // Chunks of the tracks take turns, as a camera writes them.
  const turns = Array.from({ length: Math.max(0, ...tracks.map(({ chunks }) => chunks.length)) }, (_, turn) =>
    tracks.flatMap(({ chunks }, index) => (chunks[turn] ? [{ index, bytes: chunks[turn].flat() }] : [])),
  ).flat();
  const index = (places: readonly number[][]) =>
    box('moov', [...MVHD, ...tracks.flatMap((each, at) => track(each, places[at] ?? [])), ...inMovie]);
  const blank = tracks.map(({ chunks }) => chunks.map(() => 0));
  const start = FTYP.length + before.length + (indexFirst ? index(blank).length : 0) + 8;
  const places: number[][] = tracks.map(() => []);
  let at = start;
  for (const { index: which, bytes } of turns) {
    places[which]?.push(at);
    at += bytes.length;
  }
  const data = box(
    'mdat',
    turns.flatMap(({ bytes }) => bytes),
  );
  const parts = indexFirst ? [index(places), data] : [data, index(places)];

  return { bytes: Uint8Array.from([...FTYP, ...before, ...parts.flat(), ...after]), places };
}

const file = (bytes: Uint8Array<ArrayBuffer>, name = 'phim.mp4') =>
  new File([bytes], name, { type: 'video/mp4', lastModified: 1_700_000_000_000 });
/** The movie cleaned, as bytes; `null` when it went as it was. */
const cleaned = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array | null> => {
  const picked = file(bytes);
  const sent = await movieWithoutLocation(picked);

  return sent === picked ? null : bytesOf(sent);
};
/** Where two files of one size differ, as ranges. */
function changes(before: Uint8Array, after: Uint8Array): [number, number][] {
  const ranges: [number, number][] = [];
  for (let at = 0; at < before.length; at += 1) {
    if (before[at] !== after[at]) {
      const last = ranges.at(-1);
      if (last?.[1] === at) {
        last[1] = at + 1;
      } else {
        ranges.push([at, at + 1]);
      }
    }
  }

  return ranges;
}
/** Whether a file says `text`: one there is, for one that went as it was (null) would say it all the same. */
function holds(bytes: Uint8Array | null, text: string): boolean {
  expect(bytes).not.toBeNull();

  return indexOf(bytes!, ascii(text)) !== -1;
}

/** A film's pictures and sound: samples of different sizes, two and then one to a chunk. */
const FILM: Track = {
  kind: 'vide',
  chunks: [
    [
      [1, 2, 3],
      [4, 5],
    ],
    [[6, 7, 8, 9]],
    [[10]],
  ],
};
const SOUND: Track = {
  kind: 'soun',
  chunks: [
    [
      [21, 22],
      [23, 24],
    ],
    [
      [25, 26],
      [27, 28],
    ],
  ],
};

describe('movieWithoutLocation', () => {
  it.each([
    [
      "Android's, in the movie's user data",
      { inMovie: box('udta', box('\xa9xyz', [0, 18, 0x15, 0xc7, ...ascii(PLACE)])) },
    ],
    [
      "an iPhone's, in the movie's metadata",
      {
        inMovie: box('meta', [
          ...table('hdlr', 0),
          ...box('keys', ascii('mdtacom.apple.quicktime.location.ISO6709')),
          ...box('ilst', ascii(PLACE)),
        ]),
      },
    ],
    ["the file's own metadata, after its samples", { after: box('meta', ascii(PLACE)) }],
    ['XMP, in a box of its own', { before: box('uuid', [...zeros(16), ...XMP_PACKET, ...ascii(PLACE)]) }],
    ["a maker's box", { after: box('SEFT', ascii(PLACE)) }],
    ['free space where something was left', { before: box('free', ascii(PLACE)) }],
  ])('takes out %s, and moves nothing', async (_where, options) => {
    const { bytes } = movie([FILM, SOUND], options);
    expect(holds(bytes, PLACE)).toBe(true);
    const after = await cleaned(bytes);

    expect(holds(after, PLACE)).toBe(false);
    expect(after).toHaveLength(bytes.length);
    // The box that held it is free space of zeros now; every other byte is as it was.
    const at = indexOf(bytes, Object.values(options).flat()) + 4;
    expect(
      changes(bytes, after!).every(([from, to]) => from >= at && to <= at + Object.values(options).flat().length),
    ).toBe(true);
    expect(holds(after!.subarray(at), 'free')).toBe(true);
    expect(await cleaned(Uint8Array.from(after!))).toBeNull();
  });

  it("takes out what a track and its media hold besides what a player needs, 3GPP's place among it", async () => {
    const loci = box('udta', box('loci', [...zeros(6), ...ascii('Ở nhà\0'), ...ascii(PLACE)]));
    const { bytes } = movie([
      { ...FILM, extra: [...loci, ...box('meta', ascii(PLACE))] },
      { ...SOUND, inMedia: loci },
    ]);
    const after = await cleaned(bytes);

    expect(holds(after, PLACE)).toBe(false);
    expect(holds(after, 'loci')).toBe(false);
    for (const type of ['tkhd', 'mdhd', 'hdlr', 'stsz', 'stsc', 'stco', 'vide', 'soun']) {
      expect([type, holds(after, type)]).toEqual([type, true]);
    }
  });

  it.each([
    [
      'with samples of many sizes',
      [[ascii('GPS5 one'), ascii('GPS5 three')], [ascii('GPS5 x')], [ascii('GPS5 last one')]],
      false,
    ],
    [
      'with samples of one size, where each chunk starts in eight bytes',
      [[ascii('GPS5 a'), ascii('GPS5 b')], [ascii('GPS5 c')]],
      true,
    ],
  ])(
    "takes out an action camera's track of places over time, %s, and no sample beside it",
    async (_what, chunks, far) => {
      const { bytes, places } = movie([FILM, { kind: 'meta', chunks, far }, SOUND], { indexFirst: true });
      const after = await cleaned(bytes);

      expect(holds(bytes, 'GPS5')).toBe(true);
      expect(holds(after, 'GPS5')).toBe(false);
      // Its chunks are zeros, to their very ends, and its track is gone from the index.
      const gone = chunks.map((chunk, index) => {
        const from = places[1]?.[index] ?? 0;

        return [from, from + chunk.flat().length] as const;
      });
      const data = indexOf(bytes, ascii('mdat')) + 4;
      expect(
        changes(bytes.subarray(data), after!.subarray(data)).map(([from, to]) => [from + data, to + data]),
      ).toEqual(gone);
      expect(gone.every(([from, to]) => after!.subarray(from, to).every((byte) => byte === 0))).toBe(true);
      expect(after!.subarray(0, data).filter((_, at) => holds(after!.subarray(at, at + 4), 'trak'))).toHaveLength(2);
    },
  );

  it("takes out a drone's subtitles that say its place, and keeps any other", async () => {
    const said = (text: string): Track => ({ kind: 'sbtl', chunks: [[[0, text.length, ...ascii(text)]], [[0, 0]]] });
    for (const text of [
      'GPS (106.7009, 10.7769, 19)',
      '[latitude: 10.7769] [longtitude: 106.7009]',
      'HOME(106.7,10.7)',
    ]) {
      expect([text, holds(await cleaned(movie([FILM, said(text)]).bytes), text)]).toEqual([text, false]);
    }
    for (const text of ['Turn the GPS on.', 'Home, at 7.30', 'Chapter 1: Latitude']) {
      expect([text, await cleaned(movie([FILM, said(text)]).bytes)]).toEqual([text, null]);
    }
  });

  it('writes nothing over but sample data, wherever the tables of a track that goes point', async () => {
    const { bytes } = movie([FILM, { kind: 'camm', chunks: [[ascii('GPS5')], [ascii('GPS5')]] }]);
    const after = await cleaned(bytes);
    expect(holds(after, 'GPS5')).toBe(false);

    // The first of its chunks said to be in the file type box: the other goes, and the box stays.
    const lying = Uint8Array.from(bytes);
    const tables = [...lying.keys()].filter((at) => holds(lying.subarray(at, at + 4), 'stco'));
    lying.set(number(4), tables[1]! + 12);
    const kept = await cleaned(lying);
    expect(kept!.subarray(0, FTYP.length)).toEqual(lying.subarray(0, FTYP.length));
    expect(changes(lying, kept!).filter(([from]) => from < indexOf(lying, ascii('moov')))).toHaveLength(1);
  });

  it('reads a film cut off, one whose last box runs to the end, and a box past 4 GB by its long size', async () => {
    const place = box('udta', box('\xa9xyz', ascii(PLACE)));
    const index = box('moov', [...MVHD, ...track(FILM, [0, 0, 0]), ...place]);
    // The recording stopped as the phone went off: its sample data says more than there is.
    const cut = Uint8Array.from([...FTYP, ...index, ...number(5000), ...ascii('mdat'), 1, 2, 3]);
    const toTheEnd = Uint8Array.from([...FTYP, ...index, ...number(0), ...ascii('mdat'), 1, 2, 3]);
    const long = Uint8Array.from([...FTYP, ...wide('mdat', [1, 2, 3]), ...index]);

    for (const bytes of [cut, toTheEnd, long]) {
      const after = await cleaned(bytes);
      expect(holds(after, PLACE)).toBe(false);
      expect(after).toHaveLength(bytes.length);
    }
  });

  it('takes out a last box that runs to the end, all of it', async () => {
    const after = await cleaned(Uint8Array.from([...movie([FILM]).bytes, ...number(0), ...ascii('uuid10.7769')]));

    expect(holds(after, '10.7769')).toBe(false);
  });

  it('gives the same file back when there is nothing to take out, free space of zeros included', async () => {
    const { bytes } = movie([FILM, SOUND], { before: box('free', zeros(64)), inMovie: box('free', zeros(8)) });

    expect(await cleaned(bytes)).toBeNull();
  });

  it('sends what it cannot read as it was picked: a compressed index, none at all, another container, broken boxes', async () => {
    const place = box('udta', ascii(PLACE));
    const { bytes } = movie([FILM], { inMovie: place });
    const broken = Uint8Array.from(bytes);
    // The track's box said to be longer than the index it is in.
    broken.set(number(100_000), indexOf(bytes, ascii('trak')) - 4);

    for (const each of [
      Uint8Array.from([...FTYP, ...box('moov', [...box('cmov', zeros(20)), ...place])]),
      Uint8Array.from([...FTYP, ...box('mdat', [1, 2, 3]), ...place]),
      Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...ascii(`webm LOCATION ${PLACE}`)]),
      Uint8Array.from([]),
      broken,
    ]) {
      expect(await cleaned(each)).toBeNull();
    }
    const gone = file(bytes);
    vi.spyOn(gone, 'slice').mockImplementation(() => {
      throw new DOMException('The file could not be read.', 'NotReadableError');
    });
    await expect(movieWithoutLocation(gone)).resolves.toBe(gone);
  });

  it('gives up, and soon, on a file made to keep it busy, and sends it as it is', async () => {
    // A chunk said to hold four billion samples, each with a size of its own.
    const samples = movie([FILM, { kind: 'meta', chunks: [[ascii('GPS5')]] }]).bytes;
    const second = (type: string) => [...samples.keys()].filter((at) => holds(samples.subarray(at, at + 4), type))[1]!;
    samples.set([...number(0), ...number(0xffffffff)], second('stsz') + 8);
    samples.set(number(0xffffffff), second('stsc') + 16);
    // A third of a million boxes with nothing in them, after a film that says its place.
    const film = movie([FILM], { inMovie: box('udta', ascii(PLACE)) }).bytes;
    const empty = Uint8Array.from(box('free', []));
    const boxes = new Uint8Array(film.length + 330_000 * empty.length);
    boxes.set(film);
    for (let at = film.length; at < boxes.length; at += empty.length) {
      boxes.set(empty, at);
    }

    const reads = vi.spyOn(Blob.prototype, 'slice');
    for (const busy of [samples, boxes]) {
      expect(await cleaned(busy)).toBeNull();
    }
    // Small boxes are read many at a time.
    expect(reads.mock.calls.length).toBeLessThan(3000);
    reads.mockRestore();
  });

  it("never reads the film's samples into memory, and keeps its name, type and date", async () => {
    const large: Track = { kind: 'vide', chunks: [[new Array<number>(3_000_000).fill(7)]] };
    const picked = file(movie([large], { inMovie: box('udta', ascii(PLACE)) }).bytes, 'chuyến đi.mov');
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
    const sent = await movieWithoutLocation(picked);
    const sizes = await Promise.all(
      read.mock.results.map(async (result) => ((await result.value) as ArrayBuffer).byteLength),
    );
    read.mockRestore();

    expect(sent).not.toBe(picked);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(8192);
    expect([sent.name, sent.type, sent.lastModified, sent.size]).toEqual([
      'chuyến đi.mov',
      'video/mp4',
      1_700_000_000_000,
      picked.size,
    ]);
  });
});
