import { fileType } from './file-types.js';

/** A movie's bytes, as a File is made of them. */
type Bytes = Uint8Array<ArrayBuffer>;

/** A box (QuickTime calls it an atom): its type, and where it starts, where its contents do, and where it ends. */
interface Box {
  type: string;
  at: number;
  start: number;
  end: number;
}

/** A part of the file written over: with these bytes, or with zeros. */
interface Patch {
  from: number;
  to: number;
  bytes?: Bytes;
}

// The boxes a movie keeps at its top level: its file type, what lays out its
// tracks and their samples, whole or in fragments, and the samples. Any other
// is made free space of zeros, whatever it holds: XMP (a uuid box), metadata,
// what a maker writes in a box of its own, and free space, where an editor may
// have left what was there before.
const TOP: ReadonlySet<string> = new Set([
  ...['ftyp', 'styp', 'moov', 'moof', 'mfra', 'sidx', 'ssix', 'mdat', 'wide', 'pdin'],
]);
// What the movie's own box (moov), a track (trak) and its media (mdia) keep:
// what a player needs. Not their user data (udta: Android's "©xyz" and 3GPP's
// "loci", where it was filmed, and a title and chapters too) nor their
// metadata (meta: an iPhone's "com.apple.quicktime.location.ISO6709").
const MOVIE: ReadonlySet<string> = new Set(['mvhd', 'trak', 'mvex', 'iods', 'pssh']);
const TRACK: ReadonlySet<string> = new Set(['tkhd', 'tapt', 'edts', 'tref', 'trgr', 'ttyp', 'load', 'mdia']);
const MEDIA: ReadonlySet<string> = new Set(['mdhd', 'hdlr', 'minf', 'elng']);
// The kinds of track a player shows, or keeps time by: pictures, sound, text
// under them, time codes. Any other goes, its samples too: a track of
// metadata over time, where an action camera or a phone writes its place many
// times a second (GoPro's "gpmd", Google's "camm", an iPhone's "mebx").
const SHOWN: ReadonlySet<string> = new Set([
  ...['vide', 'auxv', 'pict', 'soun', 'text', 'sbtl', 'subt', 'subp', 'clcp', 'tmcd'],
]);
const TEXT: ReadonlySet<string> = new Set(['text', 'sbtl', 'subt']);
// A drone writes its place as subtitles: "GPS (106.7009, 10.7769, 19)",
// "[latitude: 10.7769] [longtitude: 106.7009]", as its maker spells it.
const PLACE = /\b(?:GPS|HOME|latitude|longt?itude)\b\W{0,4}-?\d+\.\d/iu;
// How much of a text track is read for it: the start of its first samples.
const TEXT_READ = { chunks: 3, bytes: 4096 };
// The largest index (a moov or a moof) read into memory: hours of film have
// one of a few MB. The samples themselves, nearly all of a movie, never are.
const LARGEST_INDEX = 64 * 1024 * 1024;
// The most boxes one movie may have: a film sent in fragments has a few for
// each second. A file made of tiny ones goes as it is, before it takes long.
// What is read of a table is bounded by the file itself (samplesOf).
const BOXES = 1 << 18;
// How much of the file is read at once for the boxes at its top level: a
// box's first bytes, and the small boxes after it.
const WINDOW = 1024;
const FREE: Bytes = Uint8Array.from('free', (character) => character.charCodeAt(0));
// Zeros are written from here as often as it takes, so blanking much takes no memory.
const ZEROS: Bytes = new Uint8Array(64 * 1024);

/** Stops the read where a movie is not as its format has it, or has too many boxes: it goes as it is. */
function need(holds: boolean): asserts holds {
  if (!holds) {
    throw new RangeError('This movie cannot be read.');
  }
}

const typeAt = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));

/** The box whose first bytes are at `header` in `bytes`, and which is at `at`, up to `limit` at most; 0 is up to there. */
function boxAt(bytes: Uint8Array, header: number, at: number, limit: number): Box {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  need(header + 8 <= bytes.length);
  let size = view.getUint32(header);
  let start = at + 8;
  if (size === 1) {
    need(header + 16 <= bytes.length);
    size = view.getUint32(header + 8) * 2 ** 32 + view.getUint32(header + 12);
    start += 8;
  } else if (size === 0) {
    size = limit - at;
  }
  need(at + size >= start);

  return { type: typeAt(bytes, header + 4), at, start, end: at + size };
}

/** Reads a movie's boxes, counting them (BOXES). */
class Reader {
  private left = BOXES;

  public constructor(public readonly file: File) {}

  private count(): void {
    this.left -= 1;
    need(this.left >= 0);
  }

  /** The file's top level: only each box's first bytes are read. The last may run past the end: a film cut off. */
  public async top(): Promise<Box[]> {
    const boxes: Box[] = [];
    const { size } = this.file;
    let window = { at: 0, bytes: new Uint8Array() };
    for (let at = 0; at + 8 <= size;) {
      this.count();
      if (at + 16 > window.at + window.bytes.length) {
        window = { at, bytes: new Uint8Array(await this.file.slice(at, at + WINDOW).arrayBuffer()) };
      }
      const box = boxAt(window.bytes, at - window.at, at, size);
      need(/^[\x20-\x7e\xa9]{4}$/u.test(box.type) && box.start <= size);
      boxes.push({ ...box, end: Math.min(box.end, size) });
      at = box.end;
    }

    return boxes;
  }

  /** The boxes in `bytes` from `from` to `to`, one after another. */
  public boxes(bytes: Uint8Array, { start: from, end: to }: Pick<Box, 'start' | 'end'>): Box[] {
    const boxes: Box[] = [];
    for (let at = from; at < to;) {
      this.count();
      const box = boxAt(bytes, at, at, to);
      need(box.end <= to);
      boxes.push(box);
      at = box.end;
    }

    return boxes;
  }

  /** The box reached from `box` through one of each type in turn; null where there is none. */
  public inside(bytes: Uint8Array, box: Box, ...types: string[]): Box | null {
    let found: Box | null = box;
    for (const type of types) {
      found = found && (this.boxes(bytes, found).find((each) => each.type === type) ?? null);
    }

    return found;
  }

  /** Whether the file holds only zeros between two places: free space that says nothing. */
  public async empty(from: number, to: number): Promise<boolean> {
    for (let at = from; at < to; at += LARGEST_INDEX) {
      const bytes = new Uint8Array(await this.file.slice(at, Math.min(at + LARGEST_INDEX, to)).arrayBuffer());
      if (bytes.some((byte) => byte !== 0)) {
        return false;
      }
    }

    return true;
  }
}

/** Makes a box in `bytes` free space of zeros, its size kept, so that nothing after it moves. */
function blank(bytes: Bytes, box: Box): void {
  bytes.set(FREE, box.at + 4);
  bytes.fill(0, box.start, box.end);
}

/** Blanks every box in `within` but those `kept`; whether that took anything out. */
function blankOthers(reader: Reader, bytes: Bytes, within: Box, kept: ReadonlySet<string>): boolean {
  let changed = false;
  for (const box of reader.boxes(bytes, within)) {
    if (!kept.has(box.type)) {
      changed ||= box.type !== 'free' || bytes.subarray(box.start, box.end).some((byte) => byte !== 0);
      blank(bytes, box);
    }
  }

  return changed;
}

/**
 * Where a track's samples are in the file, a range for each chunk of them,
 * from its tables: how large each sample is (stsz), how many each chunk has
 * (stsc), and where each chunk starts (stco, or co64 past 4 GB). None for a
 * track whose samples are in fragments. A number that is not in its table
 * stops the read, so it takes no longer than the tables are, whatever they
 * say they hold.
 */
function samplesOf(reader: Reader, bytes: Uint8Array, media: Box): [from: number, to: number][] {
  const tables = reader.inside(bytes, media, 'minf', 'stbl');
  const table = (type: string) => tables && reader.inside(bytes, tables, type);
  const [sizes, spans, near, far] = ['stsz', 'stsc', 'stco', 'co64'].map(table);
  const places = near ?? far;
  need(Boolean(sizes && spans && places));
  if (!sizes || !spans || !places) {
    return [];
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  /** The number at `at`, which has to be inside `box`. */
  const read = (box: Box, at: number): number => {
    need(at + 4 <= box.end);

    return view.getUint32(at);
  };
  const same = read(sizes, sizes.start + 4);
  const samples = read(sizes, sizes.start + 8);
  const spanCount = read(spans, spans.start + 4);
  const chunkCount = read(places, places.start + 4);
  const ranges: [number, number][] = [];
  let sample = 0;
  let span = 0;
  for (let chunk = 0; chunk < chunkCount && sample < samples; chunk += 1) {
    // The entry for this chunk: each holds from its first chunk (from 1) up to the next entry's.
    while (span + 1 < spanCount && read(spans, spans.start + 8 + (span + 1) * 12) <= chunk + 1) {
      span += 1;
    }
    const count = Math.min(read(spans, spans.start + 8 + span * 12 + 4), samples - sample);
    let length = same * count;
    if (same === 0) {
      for (let index = 0; index < count; index += 1) {
        length += read(sizes, sizes.start + 12 + (sample + index) * 4);
      }
    }
    sample += count;
    const entry = places.start + 8;
    const from = near
      ? read(places, entry + chunk * 4)
      : read(places, entry + chunk * 8) * 2 ** 32 + read(places, entry + chunk * 8 + 4);
    if (length > 0) {
      ranges.push([from, from + length]);
    }
  }

  return ranges;
}

/** Whether a track of text says a place: a drone's, written over its film as subtitles (PLACE). */
async function saysPlace(reader: Reader, samples: readonly (readonly [number, number])[]): Promise<boolean> {
  for (const [from, to] of samples.slice(0, TEXT_READ.chunks)) {
    if (PLACE.test(await reader.file.slice(from, Math.min(to, from + TEXT_READ.bytes)).text())) {
      return true;
    }
  }

  return false;
}

/**
 * A movie's index (moov) cleaned in place: whether anything went, and where
 * in the file the samples of the tracks that went are. A compressed one
 * (cmov) cannot be read.
 */
async function cleanMovie(
  reader: Reader,
  bytes: Bytes,
  movie: Box,
): Promise<{ changed: boolean; samples: [number, number][] }> {
  const gone: [number, number][] = [];
  const boxes = reader.boxes(bytes, movie);
  need(boxes.some((box) => box.type === 'mvhd'));
  let changed = blankOthers(reader, bytes, movie, MOVIE);
  for (const track of boxes.filter((box) => box.type === 'trak')) {
    const media = reader.inside(bytes, track, 'mdia');
    const handler = media && reader.inside(bytes, media, 'hdlr');
    need(Boolean(media && handler && handler.start + 12 <= handler.end));
    if (!media || !handler) {
      continue;
    }
    // After its version and flags, and a field of zeros (QuickTime's "mhlr").
    const kind = typeAt(bytes, handler.start + 8);
    if (!SHOWN.has(kind) || (TEXT.has(kind) && (await saysPlace(reader, samplesOf(reader, bytes, media))))) {
      gone.push(...samplesOf(reader, bytes, media));
      blank(bytes, track);
      changed = true;
      continue;
    }
    changed = blankOthers(reader, bytes, track, TRACK) || changed;
    changed = blankOthers(reader, bytes, media, MEDIA) || changed;
  }

  return { changed, samples: gone };
}

/** What has to be written over in a movie for it to say no more where it was filmed. */
async function patchesFor(reader: Reader): Promise<Patch[]> {
  const patches: Patch[] = [];
  const top = await reader.top();
  need(top.some((box) => box.type === 'moov'));
  const data = top.filter((box) => box.type === 'mdat');
  for (const box of top) {
    if (box.type === 'moov') {
      need(box.end - box.at <= LARGEST_INDEX);
      const bytes = new Uint8Array(await reader.file.slice(box.at, box.end).arrayBuffer());
      const movie: Box = { ...box, at: 0, start: box.start - box.at, end: bytes.length };
      const { changed, samples } = await cleanMovie(reader, bytes, movie);
      if (changed) {
        patches.push({ from: box.at, to: box.end, bytes });
      }
      // Only in the file's sample data: a table that points anywhere else says nothing true.
      for (const [from, to] of samples) {
        if (data.some(({ start, end }) => start <= from && to <= end)) {
          patches.push({ from, to });
        }
      }
    } else if (!TOP.has(box.type) && !(box.type === 'free' && (await reader.empty(box.start, box.end)))) {
      patches.push({ from: box.at + 4, to: box.at + 8, bytes: FREE }, { from: box.start, to: box.end });
    }
  }

  return patches;
}

/** `file` with its patches written over it: every other part is the file's own, never read into memory. */
function patched(file: File, patches: Patch[]): File {
  const parts: BlobPart[] = [];
  let at = 0;
  for (const { from, to, bytes } of patches.sort((a, b) => a.from - b.from)) {
    // Two tracks' samples may overlap in a file made so: written over once.
    const start = Math.max(from, at);
    if (start >= to) {
      continue;
    }
    parts.push(file.slice(at, start));
    if (bytes) {
      parts.push(bytes);
    } else {
      for (let done = start; done < to; done += ZEROS.length) {
        parts.push(ZEROS.subarray(0, Math.min(ZEROS.length, to - done)));
      }
    }
    at = to;
  }
  parts.push(file.slice(at));

  return new File(parts, file.name, { type: fileType(file), lastModified: file.lastModified });
}

/**
 * `file`, a movie in the container phones film in (MP4, QuickTime's MOV,
 * 3GP), without where it was filmed. What does not show it goes, whatever it
 * holds: the user data and the metadata of the movie, of each track and of
 * the file; and a track of metadata over time, or of a drone's subtitles
 * that say its place, with its samples. Each part is made free space of
 * zeros, its size kept, so that no picture and no sound moves, and nothing
 * is encoded again: the film is the same, bit for bit.
 *
 * Only the boxes' headers and the index are read into memory, however large
 * the film is. `file` itself when there was nothing to take out, and when it
 * cannot be read: a container of another kind (WebM, MKV, AVI), an index
 * that is compressed or not as its format has it. No browser can encode a
 * film again, as it can a picture, so such a one goes as it was picked.
 * Never rejects.
 */
export async function movieWithoutLocation(file: File): Promise<File> {
  try {
    const patches = await patchesFor(new Reader(file));

    return patches.length === 0 ? file : patched(file, patches);
  } catch {
    return file;
  }
}
