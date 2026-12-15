// A glyph's outline as SVG path data, drawn as fontTools draws a TrueType glyph (glyf's Glyph.draw,
// through a TransformPen that flips y, into a BasePen): relative commands (m h v l q z), exact, with
// no zero-length segments. Coordinates are font units: an em of 960 gives the box 0 -960 960 960.

/** A coordinate in the fewest characters: 12, -3, .5, -1.5 (every value is a whole or half unit). */
function number(value) {
  if (!Number.isInteger(value * 2)) {
    throw new Error(`${value}: not a whole or half unit`);
  }
  if (Number.isInteger(value)) {
    return String(value);
  }
  const text = value.toFixed(1);
  return text.startsWith('0.') || text.startsWith('-0.') ? text.replace('0.', '.') : text;
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const middle = (a, b) => [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])];

class RelativePathPen {
  commands = [];
  at = [0, 0];
  start = [0, 0];

  moveTo(point) {
    this.commands.push(['m', [point[0] - this.at[0], point[1] - this.at[1]]]);
    this.at = this.start = point;
  }

  lineTo(point) {
    const dx = point[0] - this.at[0];
    const dy = point[1] - this.at[1];
    if (dx === 0 && dy === 0) {
      return;
    }
    this.commands.push(dy === 0 ? ['h', [dx]] : dx === 0 ? ['v', [dy]] : ['l', [dx, dy]]);
    this.at = point;
  }

  qCurveToOne(control, point) {
    if (same(control, this.at) && same(point, this.at)) {
      return;
    }
    const [x, y] = this.at;
    this.commands.push(['q', [control[0] - x, control[1] - y, point[0] - x, point[1] - y]]);
    this.at = point;
  }

  // BasePen.qCurveTo: off-curve points then an on-curve one, or null for a contour with none, split
  // at the on-curve points implied halfway between two off-curve ones.
  qCurveTo(points) {
    const controls = points.length - 1;
    if (points.at(-1) === null) {
      const implied = middle(points.at(-2), points[0]);
      this.moveTo(implied);
      points = [...points.slice(0, -1), implied];
    }
    if (controls === 0) {
      this.lineTo(points[0]);
      return;
    }
    for (let i = 0; i < points.length - 2; i++) {
      this.qCurveToOne(points[i], middle(points[i], points[i + 1]));
    }
    this.qCurveToOne(points.at(-2), points.at(-1));
  }

  closePath() {
    this.commands.push(['z', []]);
    this.at = this.start;
  }

  d() {
    let out = '';
    let last = null;
    for (const [command, values] of this.commands) {
      const text = values.map(number).join(' ').replaceAll(' -', '-');
      // A command repeats without its letter; a value then needs a separator unless it starts with "-".
      if (command === last && command !== 'z') {
        out += text.startsWith('-') ? text : ` ${text}`;
      } else {
        out += command + text;
      }
      last = command;
    }
    return out;
  }
}

/** A glyph's path data, its points moved right by `offset` (hmtx's lsb less the glyph's xMin). */
export function svgPath(glyph, offset = 0) {
  const pen = new RelativePathPen();
  for (const contour of glyph.contours) {
    // Font units, y up, into the box, y down.
    let points = contour.map(({ x, y }) => [x + offset, y === 0 ? 0 : -y]);
    let onCurve = contour.map((point) => point.onCurve);
    if (!onCurve.includes(true)) {
      pen.qCurveTo([...points, null]);
    } else {
      // Rotated to end on its first on-curve point, where the contour starts.
      const first = onCurve.indexOf(true) + 1;
      points = [...points.slice(first), ...points.slice(0, first)];
      onCurve = [...onCurve.slice(first), ...onCurve.slice(0, first)];
      pen.moveTo(points.at(-1));
      while (points.length) {
        const next = onCurve.indexOf(true) + 1;
        if (next === 1) {
          // The last line is closePath's.
          if (points.length > 1) {
            pen.lineTo(points[0]);
          }
        } else {
          pen.qCurveTo(points.slice(0, next));
        }
        points = points.slice(next);
        onCurve = onCurve.slice(next);
      }
    }
    pen.closePath();
  }
  return pen.d();
}
