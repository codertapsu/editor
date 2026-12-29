// What loads as it is first needed is a chunk of its own, which an app
// downloads only then: the suggestion list (with Floating UI, which places
// it, and editor-core's reading of typed days, which "@" lists), a chip's
// row, the chips' search sheet and date sheet, what reads resolve's
// answers, what draws the picture under a chip alone on its line, what
// keeps a to-do in step with its task, what makes a pasted link its chip,
// what draws a link alone on its line as a card, what runs a to-do action
// (the line it is given, the to-do followed, the chip it gives back, its
// notices), of which only the buttons are in the first load, the template
// sheet, with what reads a template and puts it in, what turns a recording
// into text, and the grip a block is dragged by. A bundler
// splits a module out only while no module of the first load imports it
// statically: one static import anywhere in it puts the chunk back in the
// entry's, and the size budget with it. Type imports are erased, and may
// stay.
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

/** What the package's entry loads up front: the modules its static imports reach, in turn, and the packages. */
function firstLoad(): { modules: Set<string>; packages: Set<string> } {
  const loaded = new Set<string>();
  const packages = new Set<string>();
  const visit = (path: string) => {
    if (loaded.has(path)) {
      return;
    }
    loaded.add(path);
    for (const [, type, from, bare] of readFileSync(path, 'utf8').matchAll(STATICS)) {
      const specifier = from ?? bare ?? '';
      if (type) {
        continue;
      }
      if (specifier.startsWith('.')) {
        visit(sourceOf(path, specifier));
      } else {
        packages.add(specifier);
      }
    }
  };
  visit(join(SRC, 'index.ts'));

  return { modules: new Set([...loaded].map(name)), packages };
}

/** Every import() of one of `wanted`, as "importer: chunk name <- module". */
function loaders(wanted: readonly string[]): string[] {
  return modules(SRC)
    .flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(DYNAMICS)]
        .filter(([, type, , specifier]) => !type && specifier?.startsWith('.'))
        .map(([, , chunk, specifier]) => [chunk, name(sourceOf(path, specifier ?? ''))] as const)
        .filter(([, module]) => wanted.includes(module))
        .map(([chunk, module]) => `${name(path)}: ${chunk ?? '(unnamed)'} <- ${module}`),
    )
    .sort();
}

const LATER = [
  'block-handle.tsx',
  'chip-flows.tsx',
  'comments-chunk.ts',
  'desktop/comments-panel.tsx',
  'editor/after-composition.ts',
  'editor/card-room.ts',
  'editor/chip-pictures.ts',
  'editor/comment-places.ts',
  'editor/comments-session.ts',
  'editor/comments-store.ts',
  'editor/date-choices.ts',
  'editor/drag-blocks.ts',
  'editor/draw-link-cards.ts',
  'editor/link-chips.ts',
  'editor/month-days.ts',
  'editor/open-picture.ts',
  'editor/own-todos.ts',
  'editor/picture-edit.ts',
  'editor/quick-days.ts',
  'editor/reference-states.ts',
  'editor/templates.ts',
  'editor/todo-actions.ts',
  'editor/todo-line.ts',
  'editor/transcribe.ts',
  'editor/voice-recorder.ts',
  'mobile/chip-row.tsx',
  'mobile/comment-composer.tsx',
  'mobile/comments-list.tsx',
  'mobile/comments-sheet.tsx',
  'mobile/date-sheet.tsx',
  'mobile/month-calendar.tsx',
  'mobile/picture-sheet.tsx',
  'mobile/reference-sheet.tsx',
  'mobile/suggestion-list.tsx',
  'mobile/template-sheet.tsx',
  'mobile/voice-sheet.tsx',
  'use-block-drag.tsx',
];

describe('what loads as it is first needed', () => {
  it('is no part of the first load', () => {
    const { modules: loaded } = firstLoad();

    expect(loaded.has('rich-editor-root.tsx')).toBe(true);
    expect(LATER.filter((module) => loaded.has(module))).toEqual([]);
  });

  it('nor is Floating UI, which only the suggestion list uses', () => {
    const { packages } = firstLoad();

    expect(packages.has('@tiptap/core')).toBe(true);
    expect(packages.has('@floating-ui/dom')).toBe(false);
  });

  it("nor is editor-core's reading of typed days, which only the list's days use", () => {
    const { packages } = firstLoad();

    expect(packages.has('@codertapsu/editor-core')).toBe(true);
    expect(packages.has('@codertapsu/editor-core/date-query')).toBe(false);
  });

  it('is loaded with import() by one module each, in a chunk of its own name', () => {
    expect(loaders(LATER)).toEqual([
      'editor/chip-view.ts: editor-chip-pictures <- editor/chip-pictures.ts',
      'editor/chip-view.ts: editor-chip-states <- editor/reference-states.ts',
      'editor/chip-view.ts: editor-own-todos <- editor/own-todos.ts',
      'editor/link-cards.ts: editor-link-cards <- editor/draw-link-cards.ts',
      'editor/pasted-links.ts: editor-link-chips <- editor/link-chips.ts',
      'editor/suggestion-menu.ts: editor-suggestions <- mobile/suggestion-list.tsx',
      'use-block-handle.tsx: editor-block-handle <- block-handle.tsx',
      'use-comments.tsx: editor-comments <- comments-chunk.ts',
      'use-picture-edit.tsx: editor-picture <- mobile/picture-sheet.tsx',
      'use-references.tsx: editor-chip-flows <- chip-flows.tsx',
      'use-references.tsx: editor-chip-row <- mobile/chip-row.tsx',
      'use-speech-to-text.ts: editor-transcribe <- editor/transcribe.ts',
      'use-templates.tsx: editor-templates <- mobile/template-sheet.tsx',
      'use-todo-actions.ts: editor-todo-actions <- editor/todo-actions.ts',
      'use-voice-notes.tsx: editor-voice <- mobile/voice-sheet.tsx',
    ]);
  });
});
