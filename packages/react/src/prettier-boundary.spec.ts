// Prettier comes only with the `./prettier` entry, so an app that lends no
// formatter bundles none of it: the editor's other entries never reach an
// import of it. The entry imports the formatter module, and only that module
// imports Prettier. No module imports the entry's own, so an app reaches it
// only by importing `@codertapsu/editor-react/prettier`.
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

/** The modules whose source has an import or export from a specifier this matches. */
function importing(specifier: RegExp): string[] {
  const from = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]+)['"]/g;

  return modules(SRC)
    .filter((path) => [...readFileSync(path, 'utf8').matchAll(from)].some(([, name]) => specifier.test(name ?? '')))
    .map((path) => relative(SRC, path).split(sep).join('/'))
    .sort();
}

describe('where Prettier is imported', () => {
  it('only in the formatter module', () => {
    expect(importing(/^prettier(?:\/|$)/)).toEqual(['editor/code-beautify.ts']);
  });

  it("whose only importer is the ./prettier entry's module", () => {
    expect(importing(/(?:^|\/)code-beautify(?:\.js)?$/)).toEqual(['prettier.ts']);
  });

  it("which no module imports, the package's own entry included", () => {
    expect(importing(/^\.{1,2}\/(?:.*\/)?prettier(?:\.js)?$/)).toEqual([]);
  });
});
