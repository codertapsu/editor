/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// What content.css promises beyond the read view's blocks on a screen: the
// picture viewer, which is built on <body>, outside the read view.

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
