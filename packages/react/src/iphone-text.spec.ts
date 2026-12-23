/**
 * @vitest-environment node
 */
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
});
