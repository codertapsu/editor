// What sends files (createUploadEngine), with what checks a file's type
// (file-types.ts), tells a picture by its bytes (picture-type.ts), draws its
// card (UploadCard, upload-card-spots.ts) and makes a picture smaller
// (prepareImage), is a chunk of its own, loaded with the first file that
// goes (loadUploadEngine), so that the editor's first load stays small. A
// value imported from any of them by a module of the first load would bring
// it back into that load, which the first load's size budget, with room to
// spare, would not say at once. So only the loader imports the engine, and
// only with a dynamic import, and only the chunk's own modules import the
// others. A type imported (`import type`) is no import once built.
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

/**
 * The modules that import a specifier this matches, each with how: "static"
 * for an import or an export from it that is not a type's alone, "dynamic"
 * for `import()`.
 */
function importers(specifier: RegExp): string[] {
  const statically = /(?:^|[\n;])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s*)?['"]([^'"]+)['"]/g;
  // A comment may come first: the name a bundler gives the chunk.
  const dynamically = /\bimport\s*\(\s*(?:\/\*[^*]*\*\/\s*)?['"]([^'"]+)['"]\s*\)/g;

  return modules(SRC)
    .flatMap((path) => {
      const source = readFileSync(path, 'utf8');
      const name = relative(SRC, path).split(sep).join('/');
      const how = (pattern: RegExp) => [...source.matchAll(pattern)].some(([, from]) => specifier.test(from ?? ''));

      return [...(how(statically) ? [`${name} (static)`] : []), ...(how(dynamically) ? [`${name} (dynamic)`] : [])];
    })
    .sort();
}

describe('where what sends files is imported', () => {
  it('the engine: only by its loader, when the first file goes', () => {
    expect(importers(/(?:^|\/)upload-engine(?:\.js)?$/)).toEqual(['upload-engine-loader.ts (dynamic)']);
  });

  it('the engine: in a chunk named for webpack, "editor-uploads", as the editor\'s other chunks are named', () => {
    const loader = readFileSync(join(SRC, 'upload-engine-loader.ts'), 'utf8');

    expect(loader).toMatch(
      /\bimport\(\s*\/\*\s*webpackChunkName:\s*"editor-uploads"\s*\*\/\s*'\.\/upload-engine\.js'\s*\)/,
    );
  });

  it('what makes pictures smaller: only by the engine', () => {
    expect(importers(/(?:^|\/)prepare-image(?:\.js)?$/)).toEqual(['upload-engine.ts (static)']);
  });

  it("a file's card: only by the engine", () => {
    expect(importers(/(?:^|\/)upload-card(?:\.js)?$/)).toEqual(['upload-engine.ts (static)']);
  });

  it('what draws the cards, and places them once a block went in: only by the engine', () => {
    expect(importers(/(?:^|\/)upload-card-spots(?:\.js)?$/)).toEqual(['upload-engine.ts (static)']);
  });

  it("what tells a file's type: only by the engine, what makes pictures smaller and cleans them and films, and the voice recorder", () => {
    expect(importers(/(?:^|\/)file-types(?:\.js)?$/)).toEqual([
      'editor/movie-location.ts (static)',
      'editor/prepare-image.ts (static)',
      'editor/voice-recorder.ts (static)',
      'editor/without-location.ts (static)',
      'upload-engine.ts (static)',
    ]);
  });

  it('what takes out of a film where it was filmed: only by the engine', () => {
    expect(importers(/(?:^|\/)movie-location(?:\.js)?$/)).toEqual(['upload-engine.ts (static)']);
  });

  it('what tells a picture or a film by its bytes: only by the engine', () => {
    expect(importers(/(?:^|\/)picture-type(?:\.js)?$/)).toEqual(['upload-engine.ts (static)']);
  });

  it('what takes out of a picture where it was taken: only by what makes pictures smaller', () => {
    expect(importers(/(?:^|\/)without-location(?:\.js)?$/)).toEqual(['editor/prepare-image.ts (static)']);
  });
});
