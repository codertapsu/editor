import { keepPlace } from './keep-place.js';

const FILM = 'https://cdn.example.com/film.mp4';
const OTHER = 'https://cdn.example.com/other.mp4';
const DAY = 24 * 60 * 60 * 1000;

/** A storage as a page has: strings under keys. */
function memory() {
  const kept = new Map<string, string>();

  return {
    kept,
    getItem: vi.fn((key: string) => kept.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void kept.set(key, value)),
  };
}

/** jsdom plays no media: a player whose loading and playing are done by hand, its events as a browser's. */
class Player {
  public readonly element: HTMLVideoElement;
  private readonly state = { readyState: 0, duration: Number.NaN, currentTime: 0 };
  /** Every time the code went to. */
  public readonly gone: number[] = [];

  public constructor(src = FILM) {
    this.element = document.createElement('video');
    this.element.setAttribute('src', src);
    const { state, gone } = this;
    Object.defineProperties(this.element, {
      readyState: { get: () => state.readyState },
      duration: { get: () => state.duration },
      currentTime: {
        get: () => state.currentTime,
        set: (time: number) => {
          gone.push(time);
          state.currentTime = time;
        },
      },
    });
  }

  private say(...events: string[]): void {
    events.forEach((event) => this.element.dispatchEvent(new Event(event)));
  }

  public load(duration: number): this {
    Object.assign(this.state, { readyState: 1, duration });
    this.say('loadedmetadata');

    return this;
  }

  /** Another address: what was loaded goes, and the time with it. */
  public open(src: string): this {
    this.element.setAttribute('src', src);
    Object.assign(this.state, { readyState: 0, duration: Number.NaN, currentTime: 0 });
    this.say('emptied', 'timeupdate');

    return this;
  }

  /** Plays on to a time, saying so four times a second. */
  public playTo(time: number): this {
    while (this.state.currentTime < time) {
      this.state.currentTime = Math.min(time, this.state.currentTime + 0.25);
      this.say('timeupdate');
    }

    return this;
  }

  /** The reader takes the timeline there. */
  public drag(time: number): this {
    this.state.currentTime = time;
    this.say('timeupdate');

    return this;
  }

  public stop(): this {
    this.say('pause');

    return this;
  }
}

describe('keepPlace', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-24T08:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Where a film loaded anew goes to; null where it stays at its beginning. */
  function placeOf(storage: ReturnType<typeof memory>, src = FILM, duration = 600): number | null {
    const player = new Player(src);
    const stop = keepPlace(player.element, storage);
    player.load(duration);
    stop();

    return player.gone.length ? (player.gone.at(-1) ?? null) : null;
  }

  it('goes on where it was stopped', () => {
    const storage = memory();
    const first = new Player();
    keepPlace(first.element, storage);
    first.load(600).playTo(192.6).stop();

    expect(first.gone).toEqual([]);
    expect(placeOf(storage)).toBe(192);
    // Another film's beginning is its own.
    expect(placeOf(storage, OTHER)).toBeNull();
  });

  it('keeps the place as it plays, a few seconds apart, for a page that is closed', () => {
    const storage = memory();
    const player = new Player();
    keepPlace(player.element, storage);
    player.load(600).playTo(4.75);
    expect(storage.setItem).not.toHaveBeenCalled();

    player.playTo(60);
    expect(placeOf(storage)).toBe(60);
    expect(storage.setItem).toHaveBeenCalledTimes(12);
  });

  it('writes nothing for one that is only looked at, or barely begun', () => {
    const storage = memory();
    const player = new Player();
    const stop = keepPlace(player.element, storage);
    player.load(600).playTo(4.75).stop();
    stop();
    expect(storage.setItem).not.toHaveBeenCalled();

    // Nor for one that went to its place and was not played.
    const first = new Player();
    keepPlace(first.element, storage);
    first.load(600).playTo(100).stop();
    const written = storage.setItem.mock.calls.length;
    const again = new Player();
    const leave = keepPlace(again.element, storage);
    again.load(600).drag(again.element.currentTime).stop();
    leave();
    expect(again.gone).toEqual([100]);
    expect(storage.setItem).toHaveBeenCalledTimes(written);
  });

  it('starts over once it was seen to its end, or taken back to its beginning', () => {
    const storage = memory();
    const seen = new Player();
    keepPlace(seen.element, storage);
    seen.load(600).playTo(300);
    expect(placeOf(storage)).toBe(300);
    seen.playTo(600).stop();
    expect(placeOf(storage)).toBeNull();

    // The last words of a long one count as its end.
    const long = new Player();
    keepPlace(long.element, storage);
    long.load(600).playTo(569).stop();
    expect(placeOf(storage)).toBe(569);
    long.playTo(571).stop();
    expect(placeOf(storage)).toBeNull();

    const back = new Player();
    keepPlace(back.element, storage);
    back.load(600).playTo(300).drag(0);
    expect(placeOf(storage)).toBeNull();
  });

  it('starts a short one, or one without an end, at its beginning', () => {
    const storage = memory();
    for (const [duration, place] of [
      [29, null],
      [31, 20],
      [Infinity, null],
      [Number.NaN, null],
    ] as const) {
      const player = new Player();
      keepPlace(player.element, storage);
      player.load(duration).playTo(20).stop();
      expect(placeOf(storage, FILM, duration)).toBe(place);
      storage.kept.clear();
    }
  });

  it('asks whether it is followed each time', () => {
    const storage = memory();
    let followed = false;
    const player = new Player();
    keepPlace(player.element, storage, () => followed);
    player.load(600).playTo(100).stop();
    expect(storage.setItem).not.toHaveBeenCalled();

    followed = true;
    player.playTo(200).stop();
    expect(placeOf(storage)).toBe(200);
  });

  it('keeps the place of the film it plays, not of the one before it', () => {
    const storage = memory();
    const player = new Player();
    keepPlace(player.element, storage);
    player.load(600).playTo(100).stop();
    // The browser goes back to 0 as another address is opened: no place of the reader's.
    player.open(OTHER).stop();
    expect(placeOf(storage)).toBe(100);

    player.load(600).playTo(50).stop();
    expect(player.gone).toEqual([]);
    expect(placeOf(storage)).toBe(100);
    expect(placeOf(storage, OTHER)).toBe(50);

    player.open(FILM).load(600);
    expect(player.gone).toEqual([100]);
  });

  it('takes one that loaded before it came', () => {
    const storage = memory();
    const first = new Player();
    keepPlace(first.element, storage);
    first.load(600).playTo(100).stop();

    const late = new Player().load(600);
    keepPlace(late.element, storage);
    expect(late.gone).toEqual([100]);

    // Not one that has been playing for a while: it stays where the reader is.
    const playing = new Player().load(600).playTo(30);
    keepPlace(playing.element, storage);
    expect(playing.gone).toEqual([]);
  });

  it('stops, keeping the place it is at', () => {
    const storage = memory();
    const player = new Player();
    const stop = keepPlace(player.element, storage);
    player.load(600).playTo(63);
    stop();
    expect(placeOf(storage)).toBe(63);
    const written = storage.setItem.mock.calls.length;
    player.playTo(200).stop().load(600);
    expect(storage.setItem).toHaveBeenCalledTimes(written);
    expect(player.gone).toEqual([]);
  });

  it('keeps the last fifty, for a month, and no address', () => {
    const storage = memory();
    const watch = (name: number) => {
      const player = new Player(`https://cdn.example.com/${name}.mp4?signature=secret`);
      keepPlace(player.element, storage);
      player.load(600).playTo(100).stop();
    };
    const at = (name: number) => placeOf(storage, `https://cdn.example.com/${name}.mp4?signature=secret`);
    for (let name = 0; name < 51; name += 1) {
      watch(name);
    }
    expect(at(0)).toBeNull();
    expect(at(1)).toBe(100);
    expect(at(50)).toBe(100);
    expect([...storage.kept.values()].join()).not.toMatch(/cdn|mp4|secret/);

    vi.setSystemTime(Date.now() + 29 * DAY);
    expect(at(50)).toBe(100);
    vi.setSystemTime(Date.now() + 2 * DAY);
    expect(at(50)).toBeNull();
  });

  it('plays from the beginning where the storage fails, or holds something else', () => {
    const refusing = {
      getItem: () => {
        throw new Error('no storage here');
      },
      setItem: () => {
        throw new Error('no storage here');
      },
    };
    const player = new Player();
    keepPlace(player.element, refusing);
    expect(() => player.load(600).playTo(100).stop()).not.toThrow();
    expect(player.gone).toEqual([]);

    const storage = memory();
    const first = new Player();
    keepPlace(first.element, storage);
    first.load(600).playTo(100).stop();
    const [key = ''] = storage.kept.keys();
    const good = storage.kept.get(key) ?? '';
    const [number] = (JSON.parse(good) as number[][])[0] ?? [];
    for (const broken of [
      '',
      '{',
      'null',
      '7',
      '{"a":1}',
      '[null]',
      `[[${number}]]`,
      `[[${number},"100",${Date.now()}]]`,
    ]) {
      storage.kept.set(key, broken);
      expect(placeOf(storage)).toBeNull();
    }
    // A place past the end of what the address gives now.
    storage.kept.set(key, `[[${number},5000,${Date.now()}]]`);
    expect(placeOf(storage)).toBeNull();
    storage.kept.set(key, good);
    expect(placeOf(storage)).toBe(100);
  });
});
