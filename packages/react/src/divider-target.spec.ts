/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// A divider is a line one pixel tall. A band around it takes a tap on it
// (SelectMediaOnTap finds the hr); with a finger that band is 44 px tall, and
// the divider has that much room around its line, so the band never covers a
// line of text next to it and takes a tap meant for that text.

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];

/** Each rule of a stylesheet (no nesting left): its selectors, and its declarations. */
function rules(stylesheet: string): { selectors: string[]; body: string }[] {
  return Array.from(stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g), ([, selectors, body]) => ({
    selectors: (selectors ?? '').split(',').map((part) => part.trim()),
    body: body ?? '',
  }));
}

/**
 * What each `@media (pointer: coarse)` block holds, to its own closing brace:
 * the blocks sit inside a layer, so the first brace at a line's start would
 * be the layer's, and every rule after the first block would count as one.
 */
function coarseBlocks(stylesheet: string): string[] {
  const opening = '@media (pointer: coarse) {';
  const blocks: string[] = [];
  for (let at = stylesheet.indexOf(opening); at >= 0; at = stylesheet.indexOf(opening, at + opening.length)) {
    let depth = 1;
    let end = at + opening.length;
    for (; depth > 0 && end < stylesheet.length; end += 1) {
      depth += stylesheet[end] === '{' ? 1 : stylesheet[end] === '}' ? -1 : 0;
    }
    blocks.push(stylesheet.slice(at + opening.length, end - 1));
  }

  return blocks;
}

describe("a divider's tap target in the editor", () => {
  const stylesheet = compile(join(__dirname, '../scss/editor.scss'), {
    loadPaths: LOAD_PATHS,
    style: 'expanded',
  }).css;
  /** The rules that apply with a finger: inside `@media (pointer: coarse)`. */
  const coarse = rules(coarseBlocks(stylesheet).join('\n'));
  const px = (body: string | undefined, property: RegExp) => Number(property.exec(body ?? '')?.[1]);

  it('reads the rules with a finger and no other', () => {
    expect(coarse.length).toBeGreaterThan(0);
    expect(coarse.every(({ body }) => !body.includes('@media'))).toBe(true);
    // The divider's band without a finger is 10 px either side: not one of them.
    expect(
      coarse.some(
        ({ selectors, body }) => selectors.some((s) => s.endsWith(' hr::before')) && /inset: -10px 0;/.test(body),
      ),
    ).toBe(false);
  });

  it('is 44 px tall with a finger, all of it room the divider takes above and below its line', () => {
    const band = coarse.find((rule) => rule.selectors.some((selector) => selector.endsWith(' hr::before')));
    const box = coarse.find(
      (rule) => rule.selectors.some((selector) => selector.endsWith(' hr')) && rule.body.includes('margin-block'),
    );
    const reach = px(band?.body, /inset: -(\d+)px 0/);
    const room = px(box?.body, /margin-block: (\d+)px/);

    expect(reach * 2).toBeGreaterThanOrEqual(44);
    expect(room).toBeGreaterThanOrEqual(reach);
  });
});
