import {
  type Frame,
  isTouched,
  keptSize,
  moveFrame,
  paintPicture,
  type PictureEdit,
  type Spot,
  turned,
  turnedSize,
  turnLeft,
  UNTOUCHED,
  unturned,
  WHOLE,
} from './picture-edit.js';

const frame = (left: number, top: number, right: number, bottom: number): Frame => ({ left, top, right, bottom });
const LEAST: Spot = [0.1, 0.1];
const round = (values: readonly number[]) => values.map((value) => Math.round(value * 1000) / 1000);
const sides = ({ left, top, right, bottom }: Frame) => round([left, top, right, bottom]);

describe('a picture turned', () => {
  it('has on top what was on the right', () => {
    expect(turned([1, 0], 1)).toEqual([0, 0]);
    expect(turned([1, 1], 1)).toEqual([1, 0]);
    expect(round(turned([0.2, 0.3], 1))).toEqual([0.3, 0.8]);
    expect(round(turned([0.2, 0.3], 2))).toEqual([0.8, 0.7]);
    expect(round(turned([0.2, 0.3], 3))).toEqual([0.7, 0.2]);
  });

  it('gives each place back where it was', () => {
    for (const turns of [0, 1, 2, 3]) {
      expect(round(unturned(turned([0.2, 0.3], turns), turns))).toEqual([0.2, 0.3]);
    }
  });

  it('stands when it lay, with the same part of it kept and the same drawn on it', () => {
    const strokes = [{ tool: 'pen' as const, color: 'red', width: 0.01, points: [[0.2, 0.3]] as Spot[] }];
    let edit: PictureEdit = { turns: 0, frame: frame(0.1, 0.2, 0.5, 0.9), strokes };
    expect(turnedSize({ width: 400, height: 300 }, 1)).toEqual({ width: 300, height: 400 });
    edit = turnLeft(edit);
    expect(edit.turns).toBe(1);
    expect(sides(edit.frame)).toEqual([0.2, 0.5, 0.9, 0.9]);
    expect(edit.strokes).toBe(strokes);

    edit = turnLeft(turnLeft(turnLeft(edit)));
    expect(edit.turns).toBe(0);
    expect(sides(edit.frame)).toEqual([0.1, 0.2, 0.5, 0.9]);
  });
});

describe('what is kept of a picture', () => {
  it('is moved by its sides, never past the picture nor smaller than it may be', () => {
    const middle = frame(0.2, 0.2, 0.8, 0.8);

    expect(sides(moveFrame(middle, { x: -1, y: -1 }, 0.1, -0.1, LEAST))).toEqual([0.3, 0.1, 0.8, 0.8]);
    expect(sides(moveFrame(middle, { x: 1, y: 0 }, 0.5, 0.5, LEAST))).toEqual([0.2, 0.2, 1, 0.8]);
    expect(sides(moveFrame(middle, { x: -1, y: 1 }, 0.9, -0.9, LEAST))).toEqual([0.7, 0.2, 0.8, 0.3]);
    expect(sides(moveFrame(middle, { x: 1, y: -1 }, -0.9, 0.9, LEAST))).toEqual([0.2, 0.7, 0.3, 0.8]);
  });

  it('is moved whole, and keeps its size at the picture’s edge', () => {
    expect(sides(moveFrame(frame(0.2, 0.2, 0.6, 0.8), { x: 0, y: 0 }, 0.9, -0.1, LEAST))).toEqual([0.6, 0.1, 1, 0.7]);
    expect(sides(moveFrame(WHOLE, { x: 0, y: 0 }, 0.3, 0.3, LEAST))).toEqual([0, 0, 1, 1]);
  });

  it('is as large as its own pixels, or as large as it may be', () => {
    const picture = { width: 4000, height: 3000 };
    const edit = { ...UNTOUCHED, frame: frame(0, 0, 0.5, 0.5) };

    expect(keptSize(picture, edit, 9000)).toEqual({ width: 2000, height: 1500 });
    expect(keptSize(picture, edit, 1000)).toEqual({ width: 1000, height: 750 });
    expect(keptSize(picture, turnLeft(edit), 1000)).toEqual({ width: 750, height: 1000 });
    expect(keptSize({ width: 3, height: 3 }, { ...edit, frame: frame(0, 0, 0.1, 0.1) }, 100)).toEqual({
      width: 1,
      height: 1,
    });
  });

  it('is all of it until something was done', () => {
    expect(isTouched(UNTOUCHED)).toBe(false);
    expect(isTouched(turnLeft(UNTOUCHED))).toBe(true);
    expect(isTouched({ ...UNTOUCHED, frame: frame(0, 0, 1, 0.9) })).toBe(true);
    expect(isTouched({ ...UNTOUCHED, strokes: [{ tool: 'pen', color: 'red', width: 1, points: [] }] })).toBe(true);
    expect(isTouched(turnLeft(turnLeft(turnLeft(turnLeft(UNTOUCHED)))))).toBe(false);
  });
});

describe('painting it', () => {
  /** A canvas's context that keeps what it is told, and where its pen is by the matrix it is given. */
  function pen() {
    let matrix = [1, 0, 0, 1, 0, 0];
    const said: string[] = [];
    const times = (a: number, b: number, c: number, d: number, e: number, f: number) => {
      const [ma, mb, mc, md, me, mf] = matrix as [number, number, number, number, number, number];
      matrix = [
        ma * a + mc * b,
        mb * a + md * b,
        ma * c + mc * d,
        mb * c + md * d,
        ma * e + mc * f + me,
        mb * e + md * f + mf,
      ];
    };
    const at = (x: number, y: number) => {
      const [a, b, c, d, e, f] = matrix as [number, number, number, number, number, number];

      return round([a * x + c * y + e, b * x + d * y + f]).join(',');
    };
    const context = {
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      scale: (x: number, y: number) => times(x, 0, 0, y, 0, 0),
      translate: (x: number, y: number) => times(1, 0, 0, 1, x, y),
      transform: times,
      drawImage: (_image: unknown, x: number, y: number, width: number, height: number) =>
        said.push(`image ${at(x, y)} ${at(x + width, y + height)}`),
      moveTo: (x: number, y: number) => said.push(`from ${at(x, y)}`),
      lineTo: (x: number, y: number) => said.push(`to ${at(x, y)}`),
      quadraticCurveTo: (_bx: number, _by: number, x: number, y: number) => said.push(`bend ${at(x, y)}`),
      stroke: () => said.push('stroke'),
    };

    return { said, context: context as unknown as CanvasRenderingContext2D };
  }
  const image = {} as HTMLImageElement;
  const picture = { width: 400, height: 200 };

  it('puts the part asked for over the whole canvas', () => {
    const { said, context } = pen();
    paintPicture(context, image, picture, UNTOUCHED, frame(0.5, 0, 1, 1), { width: 100, height: 100 });

    expect(said).toEqual(['image -100,0 100,100']);
  });

  it.each([
    [1, 'image 0,400 200,0'],
    [2, 'image 400,200 0,0'],
    [3, 'image 200,0 0,400'],
  ])('turns it by %i quarters to the left', (turns, drawn) => {
    const { said, context } = pen();
    paintPicture(context, image, picture, { ...UNTOUCHED, turns }, WHOLE, turnedSize(picture, turns));

    expect(said).toEqual([drawn]);
  });

  it('draws a line through where the hand went, and an arrow with its head at its end, turned with the picture', () => {
    const points: Spot[] = [
      [0, 0],
      [0.5, 0],
      [0.5, 0.5],
    ];
    const line = pen();
    paintPicture(
      line.context,
      image,
      picture,
      { ...UNTOUCHED, strokes: [{ tool: 'pen', color: 'red', width: 0.01, points }] },
      WHOLE,
      picture,
    );
    expect(line.said.slice(1)).toEqual(['from 0,0', 'bend 100,0', 'bend 200,50', 'to 200,100', 'stroke']);

    const arrow = pen();
    paintPicture(
      arrow.context,
      image,
      picture,
      {
        ...UNTOUCHED,
        turns: 1,
        strokes: [
          {
            tool: 'arrow',
            color: 'red',
            width: 0.01,
            points: [
              [0, 0],
              [0.5, 0],
            ],
          },
        ],
      },
      WHOLE,
      { width: 200, height: 400 },
    );
    // To the right on the picture as it was: up, now that it is turned.
    expect(arrow.said.slice(1, 3)).toEqual(['from 0,400', 'to 0,200']);
    const heads = arrow.said.slice(3, 7).filter((each) => each.startsWith('to'));
    expect(heads).toHaveLength(2);
    // Both lines of the head go back down from its end, one on either side.
    const ends = heads.map((each) => each.slice(3).split(',').map(Number));
    expect(ends.every(([, y]) => y > 200 && y < 400)).toBe(true);
    expect(ends[0][0]).toBeCloseTo(-ends[1][0]);
  });

  it('draws a dot for a press, and nothing for a line of no place', () => {
    const { said, context } = pen();
    const strokes = [
      { tool: 'pen' as const, color: 'red', width: 0.01, points: [[0.5, 0.5]] as Spot[] },
      { tool: 'pen' as const, color: 'red', width: 0.01, points: [] },
    ];
    paintPicture(context, image, picture, { ...UNTOUCHED, strokes }, WHOLE, picture);

    expect(said.slice(1)).toEqual(['from 200,100', 'to 200,100', 'stroke']);
  });
});
