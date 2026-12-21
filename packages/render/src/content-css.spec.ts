/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// What content.css promises beyond the read view's blocks on a screen: the
// picture viewer, which is built on <body>, outside the read view, and the
// read view on paper.

const css = compile(join(__dirname, '../scss/content.scss'), { style: 'expanded' }).css;

/** The text inside each block that `prelude` opens, at any depth. */
function blocks(text: string, prelude: string): string[] {
  const found: string[] = [];
  for (let start = text.indexOf(`${prelude} {`); start >= 0; start = text.indexOf(`${prelude} {`, start + 1)) {
    const open = text.indexOf('{', start);
    let depth = 0;
    for (let at = open; at < text.length; at++) {
      depth += text[at] === '{' ? 1 : text[at] === '}' ? -1 : 0;
      if (depth === 0) {
        found.push(text.slice(open + 1, at));
        break;
      }
    }
  }
  return found;
}

/** The stylesheet without its @media and @keyframes blocks: what draws on a screen, whatever its settings. */
function plain(text: string): string {
  let rest = text;
  for (let start = rest.search(/@(media|keyframes)\b/); start >= 0; start = rest.search(/@(media|keyframes)\b/)) {
    const open = rest.indexOf('{', start);
    let depth = 0;
    let at = open;
    for (; at < rest.length; at++) {
      depth += rest[at] === '{' ? 1 : rest[at] === '}' ? -1 : 0;
      if (depth === 0) {
        break;
      }
    }
    rest = rest.slice(0, start) + rest.slice(at + 1);
  }
  return rest;
}

/** Each rule of a block's body (its own rules, not those of a block inside it), by its selector. */
function rules(body: string): Map<string, Record<string, string>> {
  return new Map(
    Array.from(body.matchAll(/([^{};]+)\{([^{}]*)\}/g), ([, selector, inner]) => [
      (selector ?? '').trim().replace(/\s+/g, ' '),
      Object.fromEntries(
        Array.from((inner ?? '').matchAll(/([-a-z]+)\s*:\s*([^;]+);/g), ([, property, value]) => [
          property,
          (value ?? '').trim(),
        ]),
      ),
    ]),
  );
}

describe("content.css's picture viewer", () => {
  const screen = rules(plain(css));
  const rule = (selector: string) => screen.get(selector);

  it('covers the page in its own layer, its colors tokens with defaults', () => {
    expect(rule('.zdoc-viewer')).toMatchObject({
      position: 'fixed',
      inset: '0',
      'z-index': 'var(--ze-z-viewer, 1065)',
      background: 'var(--ze-viewer-backdrop, rgba(0, 0, 0, 0.92))',
      color: 'var(--ze-viewer-text, #ffffff)',
      'touch-action': 'none',
    });
  });

  it('has 44 px buttons, ringed for the keyboard, one that does nothing dimmed', () => {
    expect(rule('.zdoc-viewer__button')).toMatchObject({ width: '44px', height: '44px', cursor: 'pointer' });
    expect(rule('.zdoc-viewer__button:focus-visible')).toEqual({
      outline: '2px solid currentColor',
      'outline-offset': '2px',
    });
    expect(rule('.zdoc-viewer__button[aria-disabled=true]')).toMatchObject({ opacity: '0.4' });
  });

  it('scrolls a long caption without the page', () => {
    expect(rule('.zdoc-viewer__caption')).toMatchObject({ 'overflow-y': 'auto', 'overscroll-behavior': 'contain' });
  });

  it('keeps what a screen reader hears unseen', () => {
    expect(rule('.zdoc-viewer__live')).toEqual({
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
      'clip-path': 'inset(50%)',
      'white-space': 'nowrap',
    });
  });

  it('moves only under the class the script leaves off for prefers-reduced-motion', () => {
    const moving = Array.from(screen).filter(
      ([, declarations]) => 'animation' in declarations || 'transition' in declarations,
    );
    expect(moving.map(([selector]) => selector)).toEqual(
      expect.arrayContaining(['.zdoc-viewer--animate', '.zdoc-viewer--animate .zdoc-viewer__image']),
    );
    for (const [selector, declarations] of moving.filter(([selector]) => selector.includes('zdoc-viewer'))) {
      expect(selector).toContain('.zdoc-viewer--animate');
      expect(declarations['transition'] ?? declarations['animation']).toBeDefined();
    }
  });

  it('is never printed', () => {
    expect(rules(blocks(css, '@media print').join('\n')).get('.zdoc-viewer')).toEqual({ display: 'none' });
  });

  it('makes a picture of the read view look pressable, and rings it for the keyboard', () => {
    expect(rule('.zdoc-view .zdoc-image[role=button]')).toEqual({ cursor: 'zoom-in' });
    expect(rule('.zdoc-view .zdoc-image[role=button]:focus-visible')).toMatchObject({ 'outline-offset': '2px' });
  });
});

describe('content.css on paper', () => {
  const print = rules(blocks(css, '@media print').join('\n'));
  const rule = (selector: string) => print.get(selector);

  it('prints black text on white, whatever the theme, icons drawn as they are', () => {
    expect(rule('.zdoc-view')).toEqual({ color: '#000000 !important', 'background-color': '#ffffff !important' });
    expect(rule('.zdoc-view *, .zdoc-view ::before, .zdoc-view ::after')).toEqual({ color: '#000000 !important' });
    expect(rule('.zdoc-view *:not(.zdoc-icon)')).toEqual({ 'background-color': 'transparent !important' });
    // A step's number, and a checked to-do's tick, drawn on a surface that is gone.
    expect(rule('.zdoc-view .zdoc-step::before')).toEqual({ background: 'none !important' });
    expect(rule('.zdoc-view .zdoc-task--checked > .zdoc-task__box::after')).toEqual({
      'border-color': '#000000 !important',
    });
  });

  it('prints no control: no carousel buttons, no row of tabs, no play button, no player', () => {
    expect(
      rule(
        '.zdoc-view .zdoc-tabs__list, .zdoc-view .zdoc-carousel__controls, .zdoc-view .zdoc-embed__icon, ' +
          '.zdoc-view .zdoc-embed__name, .zdoc-view .zdoc-audio',
      ),
    ).toEqual({ display: 'none' });
  });

  it("prints every tab's panel under its title, and every slide whole, one under another", () => {
    expect(rule('.zdoc-view .zdoc-tabs--wired .zdoc-tab__title')).toEqual({ display: 'block' });
    expect(rule('.zdoc-view .zdoc-tab__panel[hidden]')).toEqual({ display: 'block' });
    expect(rule('.zdoc-view .zdoc-carousel__track')).toEqual({ display: 'block', overflow: 'visible' });
    expect(rule('.zdoc-view .zdoc-carousel .zdoc-carousel__slide')).toMatchObject({
      display: 'block',
      'aspect-ratio': 'auto',
    });
    expect(rule('.zdoc-view .zdoc-carousel .zdoc-carousel__slide > .zdoc-image')).toEqual({
      height: 'auto',
      'object-fit': 'contain',
    });
  });

  it('prints folded sections open, in a rule of their own', () => {
    expect(rule('.zdoc-view details::details-content')).toEqual({ 'content-visibility': 'visible' });
  });

  it("prints an embed as its link, and an outside link's address after it, once", () => {
    expect(rule('.zdoc-view .zdoc-embed-row a.zdoc-embed')).toMatchObject({ display: 'block', border: '0' });
    expect(rule('.zdoc-view .zdoc-embed__link')).toMatchObject({ 'white-space': 'normal' });
    expect(rule('.zdoc-view a[href^=http]::after')).toMatchObject({ content: '" (" attr(href) ")"' });
    expect(rule('.zdoc-view .zdoc-embed-row a::after')).toEqual({ content: 'none' });
  });

  it("prints a file card as its name alone, without the address a link's is printed with", () => {
    expect(rule('.zdoc-view .zdoc-file-row a::after')).toEqual({ content: 'none' });
    // Each undoes the address at the same weight, so it comes after the rule that adds it.
    const order = [...print.keys()];
    const address = order.indexOf('.zdoc-view a[href^=http]::after');
    expect(order.indexOf('.zdoc-view .zdoc-file-row a::after')).toBeGreaterThan(address);
    expect(order.indexOf('.zdoc-view .zdoc-embed-row a::after')).toBeGreaterThan(address);
  });

  it('keeps a picture, a table row, a code block and a callout on one page, and pictures within it', () => {
    expect(
      rule(
        '.zdoc-view .zdoc-image, .zdoc-view .zdoc-video, .zdoc-view .zdoc-code, .zdoc-view .zdoc-callout, .zdoc-view tr',
      ),
    ).toEqual({ 'break-inside': 'avoid' });
    expect(rule('.zdoc-view img, .zdoc-view video')).toEqual({ 'max-width': '100%' });
    expect(rule('.zdoc-view .zdoc-code')).toMatchObject({ overflow: 'visible', 'white-space': 'pre-wrap' });
  });
});
