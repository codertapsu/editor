/**
 * @vitest-environment node
 */
import { join } from 'node:path';
import { compile } from 'sass';

// The editor and the read view borrow from the page only through their own
// --ze-* custom properties: each read with a default where it is used, and
// none declared here. So an app's mapping on :root always wins, and a page
// without one still draws. Every other custom property they read is their own, set on their own
// elements (--zre-*, --zdoc-*) or by their scripts (--kb-inset, --sheet-*).

// The read view's partials, which the editor's stylesheet uses, come from editor-render.
const LOAD_PATHS = [join(__dirname, '../node_modules')];
const css = (file: string) => compile(join(__dirname, file), { loadPaths: LOAD_PATHS, style: 'expanded' }).css;

const OWN = /^--(zre|zdoc)-|^--(kb-inset|sheet-room|sheet-visible|sheet-shift-end|sheet-shift-center)$/;

/** Each custom property a stylesheet reads, and whether it gives a default there. */
function reads(stylesheet: string): { name: string; fallback: boolean }[] {
  return Array.from(stylesheet.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g), ([, name, comma]) => ({
    name: name ?? '',
    fallback: comma === ',',
  }));
}

const unique = (names: string[]) => [...new Set(names)].sort();

describe("the editor's borrowed tokens", () => {
  const sheets: Record<string, string> = {};

  beforeAll(() => {
    sheets['editor'] = css('../scss/editor.scss');
    sheets['read view'] = css('../node_modules/@codertapsu/editor-render/scss/content.scss');
  });

  it('reads nothing of the page but --ze-*', () => {
    for (const [sheet, text] of Object.entries(sheets)) {
      const foreign = unique(
        reads(text)
          .map(({ name }) => name)
          .filter((name) => !name.startsWith('--ze-') && !OWN.test(name)),
      );
      expect({ sheet, foreign }).toEqual({ sheet, foreign: [] });
    }
  });

  it('gives each --ze-* a default where it is read', () => {
    for (const [sheet, text] of Object.entries(sheets)) {
      const bare = unique(
        reads(text)
          .filter(({ name, fallback }) => name.startsWith('--ze-') && !fallback)
          .map(({ name }) => name),
      );
      expect({ sheet, bare }).toEqual({ sheet, bare: [] });
    }
  });

  it('declares no --ze-* itself', () => {
    for (const [sheet, text] of Object.entries(sheets)) {
      expect({ sheet, declared: text.match(/--ze-[\w-]+\s*:/g) ?? [] }).toEqual({ sheet, declared: [] });
    }
  });

  it("stacks over the page only by the page's --ze-z-* layers", () => {
    for (const [sheet, text] of Object.entries(sheets)) {
      // A small number orders the editor's own pieces; a layer over the page is the host's.
      const literal = unique(
        Array.from(text.matchAll(/z-index:\s*([^;]+);/g), ([, value]) => (value ?? '').trim()).filter(
          (value) =>
            !/^var\(--ze-z-[a-z]+, \d+\)$/.test(value) && !(/^-?\d+$/.test(value) && Math.abs(Number(value)) < 100),
        ),
      );
      expect({ sheet, literal }).toEqual({ sheet, literal: [] });
    }
  });
});
