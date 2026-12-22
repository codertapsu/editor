// AI help is behind a tap, so all of it but its entries and what loads it
// is a chunk of its own, `editor-ai` (use-ai.tsx), which an app loads the
// first time AI help opens: its sheet, what writes the input, reads the
// answer and puts it in, and its words for errors. One static import of any
// of it from the first load would put the chunk back in the editor's, and
// the size budget with it. Type imports are erased, and may stay.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SRC = __dirname;

/** Each import or export from a specifier: `type` when erased, and the specifier. */
const STATICS =
  /(?:^|[\s;])(?:import|export)(\s+type)?\s[^'";]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\s;])import\s*['"]([^'"]+)['"]/g;
/** Each import(): `typeof` when it is a type, its chunk's name, and the specifier. */
const DYNAMICS = /(typeof\s+)?\bimport\s*\(\s*(?:\/\*\s*webpackChunkName:\s*"([^"]+)"\s*\*\/\s*)?['"]([^'"]+)['"]/g;

const name = (path: string) => relative(SRC, path).split(sep).join('/');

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

/** The source a relative specifier names from `from`, as tsc builds it: its .ts or .tsx. */
function sourceOf(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier).replace(/\.js$/, '');
  const found = ['.ts', '.tsx'].map((extension) => base + extension).find((path) => existsSync(path));
  if (!found) {
    throw new Error(`${name(from)} imports ${specifier}, which has no source`);
  }

  return found;
}

/** The modules a module reaches through its static imports, in turn, itself included. */
function reached(entry: string): Set<string> {
  const loaded = new Set<string>();
  const visit = (path: string) => {
    if (loaded.has(path)) {
      return;
    }
    loaded.add(path);
    for (const [, type, from, bare] of readFileSync(path, 'utf8').matchAll(STATICS)) {
      const specifier = from ?? bare ?? '';
      if (!type && specifier.startsWith('.')) {
        visit(sourceOf(path, specifier));
      }
    }
  };
  visit(join(SRC, entry));

  return new Set([...loaded].map(name));
}

/** AI help's own modules, its Vietnamese among them: its chunk. */
const CHUNK = [
  'editor/after-whole.ts',
  'editor/ai-apply.ts',
  'editor/ai-input.ts',
  'i18n/ai-vi.ts',
  'mobile/ai-sheet.tsx',
];

describe('AI help', () => {
  it('is in its chunk, all but its entries and what loads it: none of it is in the first load', () => {
    const first = reached('index.ts');

    expect(first.has('use-ai.tsx')).toBe(true);
    expect(CHUNK.filter((module) => first.has(module))).toEqual([]);
  });

  it('is loaded with import() by its hook alone, in a chunk named editor-ai', () => {
    const loaders = modules(SRC)
      .flatMap((path) =>
        [...readFileSync(path, 'utf8').matchAll(DYNAMICS)]
          .filter(([, type, , specifier]) => !type && specifier?.startsWith('.'))
          .map(
            ([, , chunk, specifier]) =>
              `${name(path)}: ${chunk ?? '(unnamed)'} <- ${name(sourceOf(path, specifier ?? ''))}`,
          )
          .filter((each) => CHUNK.some((module) => each.endsWith(`<- ${module}`))),
      )
      .sort();

    expect(loaders).toEqual(['use-ai.tsx: editor-ai <- mobile/ai-sheet.tsx']);
    // The sheet reaches the rest.
    expect(CHUNK.filter((module) => !reached('mobile/ai-sheet.tsx').has(module))).toEqual([]);
  });

  it('keeps AiRunError in the root export, in a module of its own that imports nothing at run time', () => {
    const imports = [...readFileSync(join(SRC, 'ai-run-error.ts'), 'utf8').matchAll(STATICS)]
      .filter(([, type]) => !type)
      .map(([, , from, bare]) => from ?? bare);

    expect(imports).toEqual([]);
    expect(readFileSync(join(SRC, 'index.ts'), 'utf8')).toMatch(
      /^export \{ AiRunError \} from '\.\/ai-run-error\.js';$/m,
    );
  });
});
