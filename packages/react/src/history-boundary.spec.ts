// Version history's sheet is a chunk of its own, which an app loads the first
// time the sheet opens (use-version-history.ts), so that its code is no part
// of the editor's first load. A bundler splits a module out only while every
// import of it is import(): one static import anywhere puts the sheet back in
// the entry chunk, and the list's helpers with it. Type imports are erased,
// and may stay.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SRC = __dirname;

/** Every module the package builds: its sources, without the specs. */
function modules(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return modules(path);
    }

    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** How a module imports another: an import or export from it, import type (erased), or import(). */
type ImportKind = 'static' | 'type' | 'dynamic';

/** Each import or export from a specifier this matches, by module, and its kind. */
function imports(specifier: RegExp): string[] {
  const patterns: [RegExp, (match: RegExpMatchArray) => ImportKind][] = [
    [/(?:^|[\s;])(?:import|export)(\s+type)?\s[^'";]*?\bfrom\s*['"]([^'"]+)['"]/g, (m) => (m[1] ? 'type' : 'static')],
    [/(?:^|[\s;])import\s*['"]([^'"]+)['"]/g, () => 'static'],
    [/(typeof\s+)?\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]([^'"]+)['"]/g, (m) => (m[1] ? 'type' : 'dynamic')],
  ];

  return modules(SRC)
    .flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      const module = relative(SRC, path).split(sep).join('/');

      return patterns.flatMap(([pattern, kind]) =>
        [...source.matchAll(pattern)]
          .filter((match) => specifier.test(match.at(-1) ?? ''))
          .map((match) => `${module}: ${kind(match)}`),
      );
    })
    .sort();
}

const SHEET = /(?:^|\/)history-sheet(?:\.js)?$/;
const LIST = /(?:^|\/)history-list(?:\.js)?$/;

describe("version history's sheet", () => {
  it('is imported with import() alone, by the hook that opens it, and elsewhere only as types', () => {
    expect(imports(SHEET).filter((each) => !each.endsWith(': type'))).toEqual(['use-version-history.ts: dynamic']);
  });

  it("is the one module that imports the list's helpers, which go in its chunk", () => {
    expect(imports(LIST)).toEqual(['mobile/history-sheet.tsx: static']);
  });
});
