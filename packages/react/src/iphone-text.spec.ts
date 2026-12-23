/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from 'sass';

describe("the editor's text on an iPhone", () => {
  const css = compile(join(__dirname, '../scss/editor.scss'), {
    loadPaths: [join(__dirname, '../node_modules')],
    style: 'expanded',
  }).css;

  it('is 16px, as iOS zooms the page for less when it takes the focus; 15px anywhere else', () => {
    // Only iOS knows -webkit-touch-callout: a Mac's Safari does not.
    const onIPhone = /@supports \(-webkit-touch-callout: none\) \{\s*\.zre__doc \{\s*font-size: 16px;\s*\}\s*\}/u;

    expect(css).toMatch(onIPhone);
    expect(/\n\.zre__doc \{([^}]*)\}/u.exec(css.replace(onIPhone, ''))?.[1]).toContain('font-size: 15px;');
  });

  it("is 16px in the emoji sheet's search too, which emoji-mart draws 1px smaller than its words", () => {
    const emojiMart = readFileSync(join(__dirname, '../node_modules/emoji-mart/dist/module.js'), 'utf8');

    expect(emojiMart).toMatch(
      /\.search input, \.search button \{\\n\s*font-size: calc\(var\(--font-size\)\s+- 1px\);/u,
    );
    expect(css).toMatch(
      /@supports \(-webkit-touch-callout: none\) \{\s*\.zre-emoji-sheet__picker em-emoji-picker \{\s*--font-size: 17px;\s*\}\s*\}/u,
    );
    // Its own size anywhere else.
    expect(css.match(/--font-size/gu)).toHaveLength(1);
  });
});
