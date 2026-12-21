// Markdown is the host's to lend (EditorHost.markdown). editor-core's
// `./markdown` entry needs marked, an optional peer, and a bundler resolves
// every import of every chunk as it builds, import() too: an app without
// marked builds only while the editor never imports the entry, nor marked.
// Their types are erased, and may be named. The editor's own Markdown
// actions are a chunk of their own, which an app loads the first time a
// paste or More options needs them (use-markdown.ts): one static import
// anywhere would put them back in the editor's first load.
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

const ENTRY = /^@codertapsu\/editor-core\/markdown$/;
const MARKED = /^marked(?:\/|$)/;
const ACTIONS = /(?:^|\/)markdown-actions(?:\.js)?$/;

describe('Markdown', () => {
  it("is never imported from editor-core's entry: only its types are named, in their model", () => {
    expect(imports(ENTRY)).toEqual(['models/editor-markdown.model.ts: type']);
  });

  it('never imports marked, not even its types', () => {
    expect(imports(MARKED)).toEqual([]);
  });

  it('has its actions imported with import() alone, by the hook that loads them, and elsewhere only as types', () => {
    expect(imports(ACTIONS).filter((each) => !each.endsWith(': type'))).toEqual(['use-markdown.ts: dynamic']);
  });
});
