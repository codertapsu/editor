/**
 * The colours a document names, as tokens rather than CSS values: a reader
 * maps each to its theme (light, dark) and to classes, which a sanitizer
 * that drops `style` keeps. The default colour is null, not a token.
 */
export const PALETTE = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
export type PaletteToken = (typeof PALETTE)[number];

/**
 * The value each token is written as where a CSS colour is stored: text
 * colour and highlight are schema-1 marks that hold one. The UI writes these,
 * and each reads back as its own token.
 */
export const PALETTE_COLORS: Readonly<Record<PaletteToken, Readonly<{ text: string; highlight: string }>>> = {
  gray: { text: '#6B7280', highlight: '#F3F4F6' },
  brown: { text: '#92400E', highlight: '#F3E8DC' },
  orange: { text: '#EA580C', highlight: '#FFEDD5' },
  yellow: { text: '#CA8A04', highlight: '#FEF9C3' },
  green: { text: '#16A34A', highlight: '#DCFCE7' },
  blue: { text: '#2563EB', highlight: '#DBEAFE' },
  purple: { text: '#9333EA', highlight: '#F3E8FF' },
  pink: { text: '#DB2777', highlight: '#FCE7F3' },
  red: { text: '#DC2626', highlight: '#FEE2E2' },
};

/** Yoopta's table cell presets, as its table stored them. */
export const YOOPTA_CELL_COLORS: Readonly<Record<'background' | 'text', Readonly<Record<PaletteToken, string>>>> = {
  background: {
    gray: 'hsl(var(--muted))',
    brown: 'hsl(30 40% 90%)',
    orange: 'hsl(30 70% 95%)',
    yellow: 'hsl(60 70% 95%)',
    green: 'hsl(120 70% 95%)',
    blue: 'hsl(210 70% 95%)',
    purple: 'hsl(270 70% 95%)',
    pink: 'hsl(330 70% 95%)',
    red: 'hsl(0 70% 95%)',
  },
  text: {
    gray: 'hsl(var(--muted-foreground))',
    brown: 'hsl(30 50% 30%)',
    orange: 'hsl(30 70% 50%)',
    yellow: 'hsl(60 70% 40%)',
    green: 'hsl(120 70% 40%)',
    blue: 'hsl(210 70% 50%)',
    purple: 'hsl(270 70% 50%)',
    pink: 'hsl(330 70% 50%)',
    red: 'hsl(0 70% 50%)',
  },
};

const normalized = (color: string) => color.trim().toLowerCase().replace(/\s+/g, ' ');

/** The palette's own values and Yoopta's presets: each is its token, whatever its hue says. */
const KNOWN = new Map<string, PaletteToken>(
  PALETTE.flatMap((token) =>
    [
      PALETTE_COLORS[token].text,
      PALETTE_COLORS[token].highlight,
      YOOPTA_CELL_COLORS.background[token],
      YOOPTA_CELL_COLORS.text[token],
    ].map((color) => [normalized(color), token] as const),
  ),
);

const NONE = new Set(['', 'transparent', 'inherit', 'initial', 'currentcolor', 'none']);

function hexToRgb(hex: string): [number, number, number] | null {
  const digits = hex.slice(1);
  const full =
    digits.length === 3 || digits.length === 4
      ? digits
          .slice(0, 3)
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : digits.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return null;
  }
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness * 100];
  }
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? ((green - blue) / delta + (green < blue ? 6 : 0)) * 60
      : max === green
        ? ((blue - red) / delta + 2) * 60
        : ((red - green) / delta + 4) * 60;
  return [hue, saturation * 100, lightness * 100];
}

function hslToRgb([hue, saturation, lightness]: [number, number, number]): [number, number, number] {
  const light = lightness / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * (saturation / 100);
  const sector = (((hue % 360) + 360) % 360) / 60;
  const second = chroma * (1 - Math.abs((sector % 2) - 1));
  const [red, green, blue] =
    sector < 1
      ? [chroma, second, 0]
      : sector < 2
        ? [second, chroma, 0]
        : sector < 3
          ? [0, chroma, second]
          : sector < 4
            ? [0, second, chroma]
            : sector < 5
              ? [second, 0, chroma]
              : [chroma, 0, second];
  const base = light - chroma / 2;
  return [red, green, blue].map((channel) => Math.round((channel + base) * 255)) as [number, number, number];
}

/** A hex, rgb() or hsl() colour as red, green and blue, 0 to 255; null for anything else. */
function rgbOf(color: string): [number, number, number] | null {
  if (color.startsWith('#')) {
    return hexToRgb(color);
  }
  const numbers = color.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (!numbers || numbers.length < 3) {
    return null;
  }
  if (/^rgba?\(/.test(color)) {
    return [numbers[0]!, numbers[1]!, numbers[2]!];
  }
  if (/^hsla?\(/.test(color)) {
    return hslToRgb([numbers[0]!, numbers[1]!, numbers[2]!]);
  }
  return null;
}

/**
 * The known colours by value, so another spelling of one (`hsl(30, 40%,
 * 90%)`, `hsl(30deg 40% 90%)`, `rgb(240, 230, 219)`) is the same colour:
 * each channel within 2 of it.
 */
const KNOWN_RGB: readonly { rgb: [number, number, number]; token: PaletteToken }[] = [...KNOWN].flatMap(
  ([color, token]) => {
    const rgb = rgbOf(color);
    return rgb ? [{ rgb, token }] : [];
  },
);

function knownByValue(color: string): PaletteToken | null {
  const rgb = rgbOf(color);
  if (!rgb) {
    return null;
  }
  const near = KNOWN_RGB.find((known) => known.rgb.every((channel, at) => Math.abs(channel - rgb[at]!) <= 2));
  return near?.token ?? null;
}

function hslOf(color: string): [number, number, number] | null {
  if (color.startsWith('#')) {
    const rgb = hexToRgb(color);
    return rgb ? rgbToHsl(rgb) : null;
  }
  const numbers = color.match(/-?\d+(?:\.\d+)?/g)?.map(Number);
  if (!numbers || numbers.length < 3) {
    return null;
  }
  if (/^rgba?\(/.test(color)) {
    return rgbToHsl([numbers[0]!, numbers[1]!, numbers[2]!]);
  }
  if (/^hsla?\(/.test(color)) {
    return [numbers[0]!, numbers[1]!, numbers[2]!];
  }
  return null;
}

/**
 * The palette token nearest a stored colour: a token as it is; one of the
 * palette's own values (`PALETTE_COLORS`) or Yoopta's presets as its token,
 * however it is spelled;
 * Yoopta's theme grays (`hsl(var(--muted))`, `--muted-foreground`) as gray;
 * any other hex, rgb() or hsl() colour by its hue (a dark orange is brown, a
 * dull one gray); null for none (transparent, inherit) and for what is not a
 * colour.
 */
export function paletteToken(value: unknown): PaletteToken | null {
  if (typeof value !== 'string') {
    return null;
  }
  const color = normalized(value);
  if ((PALETTE as readonly string[]).includes(color)) {
    return color as PaletteToken;
  }
  if (NONE.has(color)) {
    return null;
  }
  const known = KNOWN.get(color) ?? knownByValue(color);
  if (known) {
    return known;
  }
  if (/^hsl\(\s*var\(--muted(?:-foreground)?\)\s*\)$/.test(color)) {
    return 'gray';
  }

  const hsl = hslOf(color);
  if (!hsl) {
    return null;
  }
  const [hue, saturation, lightness] = [((hsl[0] % 360) + 360) % 360, hsl[1], hsl[2]];
  if (saturation < 15) {
    return 'gray';
  }
  if (hue < 15 || hue >= 345) {
    return 'red';
  }
  if (hue < 45) {
    return lightness < 35 ? 'brown' : 'orange';
  }
  if (hue < 70) {
    return 'yellow';
  }
  if (hue < 170) {
    return 'green';
  }
  if (hue < 250) {
    return 'blue';
  }
  if (hue < 290) {
    return 'purple';
  }
  return 'pink';
}

/**
 * Whether a text colour is one somebody gives to words, and not the one a
 * page draws all its text in: a browser writes that beside whatever is copied
 * off the page. The palette's own are, and Yoopta's presets; of any other,
 * none close to black, to white or to gray.
 */
export function isChosenTextColor(value: string): boolean {
  const color = normalized(value);
  if (paletteToken(color) === null) {
    return false;
  }
  if ((PALETTE as readonly string[]).includes(color) || KNOWN.has(color) || knownByValue(color)) {
    return true;
  }
  const [, saturation = 0, lightness = 0] = hslOf(color) ?? [];

  return saturation >= 25 && lightness >= 20 && lightness <= 85;
}
