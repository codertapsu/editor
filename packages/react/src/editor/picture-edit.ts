/** A place on a picture as it was opened: 0 to 1 from its left and from its top. */
export type Spot = readonly [x: number, y: number];

export interface Size {
  width: number;
  height: number;
}

/** What is kept of a picture as it is turned: its sides, 0 to 1 from the left and from the top. */
export interface Frame {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A line drawn by hand, or an arrow, from its first place to its last. */
export interface Stroke {
  tool: 'arrow' | 'pen';
  color: string;
  /** How thick it is, as a share of the picture's longer side. */
  width: number;
  /** On the picture as it was opened, so that a turn takes them along. */
  points: readonly Spot[];
}

/** What was done to a picture: turned by quarters to the left, cut, drawn on. */
export interface PictureEdit {
  turns: number;
  frame: Frame;
  strokes: readonly Stroke[];
}

export const WHOLE: Frame = { left: 0, top: 0, right: 1, bottom: 1 };
export const UNTOUCHED: PictureEdit = { turns: 0, frame: WHOLE, strokes: [] };

/** Which sides of the frame a grip moves: -1 the left or the top, 1 the right or the bottom; neither, and all of it moves. */
export interface Sides {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

const within = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));

/** A quarter to the left: what was on the right is at the top. */
const left = ([x, y]: Spot): Spot => [y, 1 - x];
const right = ([x, y]: Spot): Spot => [1 - y, x];

const times = (turns: number, step: (spot: Spot) => Spot, spot: Spot): Spot =>
  Array.from({ length: turns }).reduce<Spot>((at) => step(at), spot);

/** Where a place of the picture is once it is turned, and back. */
export const turned = (spot: Spot, turns: number): Spot => times(turns, left, spot);
export const unturned = (spot: Spot, turns: number): Spot => times(turns, right, spot);

/** The picture's size as it is turned. */
export const turnedSize = ({ width, height }: Size, turns: number): Size =>
  turns % 2 === 0 ? { width, height } : { width: height, height: width };

/** The picture a quarter further to the left, with what is kept of it and what is drawn on it. */
export function turnLeft({ turns, frame, strokes }: PictureEdit): PictureEdit {
  const [near, far] = [left([frame.right, frame.top]), left([frame.left, frame.bottom])];

  return { turns: (turns + 1) % 4, frame: { left: near[0], top: near[1], right: far[0], bottom: far[1] }, strokes };
}

/**
 * The frame with some sides moved by `dx` and `dy`, or all of it: never past
 * the picture's own sides, nor smaller than `least` (as a share of each side).
 */
export function moveFrame(frame: Frame, { x, y }: Sides, dx: number, dy: number, least: Spot): Frame {
  if (x === 0 && y === 0) {
    const across = within(dx, -frame.left, 1 - frame.right);
    const down = within(dy, -frame.top, 1 - frame.bottom);

    return {
      left: frame.left + across,
      right: frame.right + across,
      top: frame.top + down,
      bottom: frame.bottom + down,
    };
  }

  return {
    left: x === -1 ? within(frame.left + dx, 0, frame.right - least[0]) : frame.left,
    right: x === 1 ? within(frame.right + dx, frame.left + least[0], 1) : frame.right,
    top: y === -1 ? within(frame.top + dy, 0, frame.bottom - least[1]) : frame.top,
    bottom: y === 1 ? within(frame.bottom + dy, frame.top + least[1], 1) : frame.bottom,
  };
}

/** How large what is kept of a picture is, in its own pixels, or scaled down to `longest` along its longer side. */
export function keptSize(picture: Size, { turns, frame }: PictureEdit, longest: number): Size {
  const { width, height } = turnedSize(picture, turns);
  const kept = { width: width * (frame.right - frame.left), height: height * (frame.bottom - frame.top) };
  const scale = Math.min(1, longest / Math.max(kept.width, kept.height));

  return { width: Math.max(1, Math.round(kept.width * scale)), height: Math.max(1, Math.round(kept.height * scale)) };
}

/** Whether anything was done to it at all. */
export const isTouched = ({ turns, frame, strokes }: PictureEdit): boolean =>
  turns !== 0 || strokes.length > 0 || frame.left > 0 || frame.top > 0 || frame.right < 1 || frame.bottom < 1;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** An arrow's head: how long its two lines are against the arrow's thickness, and how far they open. */
const HEAD_LENGTH = 5;
const HEAD_ANGLE = Math.PI / 7;

function paintStroke(context: Context, { width, height }: Size, { tool, color, width: thick, points }: Stroke): void {
  const at = points.map(([x, y]) => [x * width, y * height] as const);
  const from = at[0];
  const to = at.at(-1);
  if (!from || !to) {
    return;
  }
  context.strokeStyle = color;
  context.lineWidth = Math.max(1, thick * Math.max(width, height));
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(...from);
  if (tool === 'arrow') {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const back = Math.min(context.lineWidth * HEAD_LENGTH, length / 2);
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    context.lineTo(...to);
    for (const side of [-HEAD_ANGLE, HEAD_ANGLE]) {
      context.moveTo(...to);
      context.lineTo(to[0] - back * Math.cos(angle + side), to[1] - back * Math.sin(angle + side));
    }
  } else {
    // Through the middle of each two places, bent towards the first of them: a hand's line has no corners.
    at.slice(1).forEach(([x, y], index) => {
      const [bx, by] = at[index] as readonly [number, number];
      context.quadraticCurveTo(bx, by, (bx + x) / 2, (by + y) / 2);
    });
    // A dot, too.
    context.lineTo(...to);
  }
  context.stroke();
}

/** The quarter turns to the left, as a canvas takes them: from the picture's own pixels to the turned picture's. */
const TURNS: readonly ((picture: Size) => readonly [number, number, number, number, number, number])[] = [
  () => [1, 0, 0, 1, 0, 0],
  ({ width }) => [0, -1, 1, 0, 0, width],
  ({ width, height }) => [-1, 0, 0, -1, width, height],
  ({ height }) => [0, 1, -1, 0, height, 0],
];

/**
 * Paints a part of an edited picture (`part`, of the picture as it is turned)
 * over the whole of a canvas `on` large: turned, and with what is drawn on it.
 */
export function paintPicture(
  context: Context,
  image: CanvasImageSource,
  picture: Size,
  { turns, strokes }: PictureEdit,
  part: Frame,
  on: Size,
): void {
  const whole = turnedSize(picture, turns);
  const across = on.width / ((part.right - part.left) * whole.width);
  const down = on.height / ((part.bottom - part.top) * whole.height);
  context.save();
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.scale(across, down);
  context.translate(-part.left * whole.width, -part.top * whole.height);
  context.transform(...(TURNS[turns] ?? (() => [1, 0, 0, 1, 0, 0] as const))(picture));
  context.drawImage(image, 0, 0, picture.width, picture.height);
  strokes.forEach((stroke) => paintStroke(context, picture, stroke));
  context.restore();
}
