// What each entry adds to an app, brotli-compressed, against a budget: `pnpm run size` after
// `pnpm run build`, and CI fails past one. The peers are left out (Tiptap, ProseMirror, React, Yjs,
// marked, and each other), since an app has them anyway.
//
// A dynamic import is a chunk of its own, which an app loads only when it is needed. So the editor
// has two budgets: its first load (the entry and what it imports statically), and everything it
// can load later too (the emoji picker and its data). So has `./prettier`, Beautify's formatter,
// which is measured with Prettier: a few hundred bytes up front, and Prettier on the first press.
// So has the read view's `./interactive`, whose picture viewer loads on the first picture opened.
// The editor's parts that load as they are first needed have a budget each too: what the chunk adds
// when it first loads, the first load already in. Each one's name says when that is. Markdown's
// actions are one of them; the Markdown itself is core's `./markdown` entry, which the host lends,
// and is measured as that entry. So is what sends the editor's files (the checks, the cards, what
// makes pictures smaller and takes their location out), which loads with the first file that goes.

import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PEERS = [
  '@tiptap',
  'react',
  'react-dom',
  'yjs',
  'y-protocols',
  'marked',
  '@codertapsu/editor-core',
  '@codertapsu/editor-render',
];

/** @param {string} name @param {string} path @param {string} limit @param {object} [options] */
const entry = (name, path, limit, options = {}) => ({ name, path, import: '*', ignore: PEERS, limit, ...options });

/** @param {string} name @param {string} path @param {string} limit */
const stylesheet = (name, path, limit) => ({ name, path, rolldown: false, limit });

/**
 * The files an entry loads up front: itself and what it imports statically, in turn (tsc writes
 * one module per file). An import() starts a chunk of its own, so it ends the walk.
 * @param {string} entryPath
 */
function firstLoad(entryPath) {
  const files = new Set();
  const statics =
    /(?:^|[\s;])(?:import|export)\s[^'";]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|(?:^|[\s;])import\s*['"](\.{1,2}\/[^'"]+)['"]/g;
  const visit = (/** @type {string} */ file) => {
    if (files.has(file)) {
      return;
    }
    files.add(file);
    for (const [, from, bare] of readFileSync(file, 'utf8').matchAll(statics)) {
      visit(resolve(dirname(file), from ?? bare));
    }
  };
  visit(fileURLToPath(new URL(entryPath, import.meta.url)));

  return files;
}

/**
 * A chunk an entry loads later, alone: what it adds once the entry's first load is in, which is
 * left out as the peers are. `options` as an entry's: `entry: ['index']` leaves out the chunks it
 * loads later in turn.
 * @param {string} name @param {string} path @param {string} limit @param {string} entryPath
 * @param {object} [options]
 */
const chunk = (name, path, limit, entryPath, options = {}) =>
  entry(name, path, limit, {
    ...options,
    // Read as the check runs, from the entry as built.
    modifyRolldownConfig: (/** @type {{ external: RegExp, output: object }} */ config) => {
      const loaded = firstLoad(entryPath);
      const dist = dirname(fileURLToPath(new URL(entryPath, import.meta.url)));

      return {
        ...config,
        external: (/** @type {string} */ id, /** @type {string | undefined} */ importer) =>
          config.external.test(id) || loaded.has(id.startsWith('.') && importer ? resolve(dirname(importer), id) : id),
        // Imported as an app's chunk would, by a short name: not by this checkout's path, whose
        // length would change the size from one machine to the next.
        output: {
          ...config.output,
          paths: (/** @type {string} */ id) => (loaded.has(id) ? `./${relative(dist, id)}` : id),
        },
      };
    },
  });

export default [
  // Without the reading of typed days, which is ./date-query's: what it measures plus about 0.5 kB.
  entry('@codertapsu/editor-core', 'packages/core/dist/esm/index.js', '20.1 kB'),
  entry('@codertapsu/editor-core/collab', 'packages/core/dist/esm/collab/index.js', '11.5 kB'),
  entry('@codertapsu/editor-core/markdown', 'packages/core/dist/esm/markdown/index.js', '22 kB'),
  // Read only where days are typed (an editor's "@" list), always beside the main entry, which draws
  // and checks the days it offers: so measured as what it adds once the main entry is in, plus about
  // 0.25 kB.
  chunk(
    '@codertapsu/editor-core/date-query, beside the main entry',
    'packages/core/dist/esm/date-query.js',
    '1.7 kB',
    'packages/core/dist/esm/index.js',
  ),
  // What keeps the place of a video or a sound file, which both the read view's interactive part and the
  // editor use, takes these three to 5.7, 3.23 and 6.1 kB: each raised to what it measures plus about 0.3 kB.
  // Which links are cards, and which addresses may be asked about, takes the first to 6.54 kB: raised likewise.
  entry('@codertapsu/editor-render', 'packages/render/dist/esm/index.js', '6.85 kB'),
  entry(
    '@codertapsu/editor-render/interactive, first load',
    'packages/render/dist/esm/interactive-blocks.js',
    '3.5 kB',
    {
      entry: ['index'],
    },
  ),
  // Chips that say what they point at now, with what asks for them and reads a day, take it to 8.16 kB,
  // link cards to 9.54 kB, and the pictures under chips to 10.62 kB: raised to that plus about 0.25 kB.
  entry(
    '@codertapsu/editor-render/interactive, with what it loads later',
    'packages/render/dist/esm/interactive-blocks.js',
    '10.9 kB',
  ),
  entry('@codertapsu/editor-render/image-viewer', 'packages/render/dist/esm/image-viewer.js', '3.25 kB'),
  // With the read view's own code, which an app that draws one has already. The pictures under chips, which
  // are on paper too, take it to 6.72 kB.
  entry('@codertapsu/editor-render/print', 'packages/render/dist/esm/print.js', '7 kB'),
  // Which links are cards, and what their pages said of themselves, for its editors and its read views alike.
  entry('@codertapsu/editor-render/link-previews', 'packages/render/dist/esm/link-previews.js', '1.7 kB'),
  // Commented passages: keeping one, finding it again, and marking it in a read view.
  entry('@codertapsu/editor-render/comments', 'packages/render/dist/esm/comment-marks.js', '2.8 kB'),
  // What the providers of the chips on a page answered, for its editors and its read views alike.
  // Reading a picture out of an answer takes it to 1.23 kB.
  entry('@codertapsu/editor-render/reference-states', 'packages/render/dist/esm/reference-states.js', '1.5 kB'),
  // The pictures under chips, for its editors and its read views alike.
  entry('@codertapsu/editor-render/reference-pictures', 'packages/render/dist/esm/reference-pictures.js', '0.8 kB'),
  entry('@codertapsu/editor-render/code-highlighter', 'packages/render/dist/esm/code-highlighter.js', '35 kB'),
  // Printing, the icons of the chips for events, projects and drawings, the chips' states, link cards and the
  // pictures under chips take it to 8.13 kB: what it measures plus about 0.25 kB.
  stylesheet('@codertapsu/editor-render/content.css', 'packages/render/dist/content.css', '8.35 kB'),
  // The counts and find and replace, together, take the first load past 68 kB, to 68.29 kB: raised by
  // the second of them to land, find and replace, to what it measures with both plus about 1 kB. What
  // must answer a paste or a drop of files at once, and hold their place while what sends them loads,
  // takes it to 69.73 kB: raised by the media pipeline to what it measures plus about 1 kB. AI help
  // adds what must work before its chunk loads, or without it: its entries (✨ and "/"), the hook that
  // decides they show, opens the sheet's frame and loads the chunk, AiRunError for hosts, and the 3
  // words of it the first load says. With the to-do actions' buttons already in, that takes it to
  // 71.10 kB: raised by AI help to what it measures plus about 1 kB. The order of the names "@" lists,
  // and who each is, take it to 72.24 kB: raised likewise. A sound file's player and what offers a voice
  // note take it to 73.15 kB: raised likewise. The words and icons of the chips for events, projects and
  // drawings, which "+" and "/" offer, take it to 75 kB: raised likewise. What asks a to-do's task, and a
  // sound file's button that has it written out, take it to 76.08 kB: raised likewise. What notices a link
  // card, and what opens a picture to crop and draw on it, take it to 77.31 kB: raised likewise. The buttons of
  // the comments, and what loads and opens them, take it to 78.47 kB: raised likewise. What holds the picture
  // under a chip, and loads what draws it, and what an iPhone's keyboard needs as one is deleted, take it to
  // 79.56 kB: raised likewise.
  entry('@codertapsu/editor-react, first load', 'packages/react/dist/index.js', '80.5 kB', { entry: ['index'] }),
  // References (chips for tasks, notes and days), pasted links as chips, Markdown's paste and export,
  // the counts' parts, find and replace, and what sends files add code that loads later, in the
  // chunks below: raised with each, to what it measures with them plus about 1 kB. The counts' and
  // find's fixes, with the count of files still on their way, take it to 188.51 kB: raised to 189.5 kB.
  // A host's to-do actions, with their own Vietnamese, take it to 191.38 kB: raised to 192.4 kB.
  // AI help, its sheet with its own Vietnamese, takes it to 198.17 kB: raised to 199.2 kB.
  // Templates (their sheet, and what reads a template and puts it in) take it to 200.87 kB: raised to
  // 201.9 kB. The calendar of the day sheet, with an iPhone's keyboard, takes it to 202.5 kB: raised to
  // 203.5 kB. What takes the place out of a film and a GIF takes it to 204.79 kB: raised to 205.8 kB.
  // Voice notes, with the player a sound file has, take it to 208.27 kB: raised to 209.3 kB. The grip
  // that drags blocks takes it to 211.95 kB: raised to 212.8 kB. Printing, and the chips for events, projects
  // and drawings, take it to 213.14 kB: raised to 214.2 kB. Templates of the person's own take it to 215.37 kB:
  // raised to 216.4 kB. A to-do and its task in step take it to 217.9 kB: raised to 218.9 kB.
  // A recording written out takes it to 219.69 kB: raised to 220.7 kB. The grip for a finger takes it to
  // 220.55 kB: raised to 221.6 kB. The sheet that crops, turns and draws on a picture takes it to 226.27 kB:
  // raised to 226.9 kB. The comments on a note's passages, with their list, take it to 233.7 kB: raised to 234.7 kB.
  // The pictures under chips take it to 236.32 kB: raised to 237.3 kB.
  entry('@codertapsu/editor-react, with what it loads later', 'packages/react/dist/index.js', '237.3 kB'),
  // With the Vietnamese only version history says, which comes with it rather than in the first load:
  // what it measures with them plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, version history when it first opens',
    'packages/react/dist/mobile/history-sheet.js',
    '4 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the outline when it first opens',
    'packages/react/dist/outline-chunk.js',
    '2 kB',
    'packages/react/dist/index.js',
  ),
  // Beside editor-render's ./comments; with the Vietnamese only it says: what it measures plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, the comments when a note first has them',
    'packages/react/dist/comments-chunk.js',
    '6.8 kB',
    'packages/react/dist/index.js',
  ),
  // The mouse's and the finger's, which share the most of it: what it measures plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, the grip that drags blocks when one is first needed',
    'packages/react/dist/block-handle.js',
    '3.9 kB',
    'packages/react/dist/index.js',
  ),
  // With the Vietnamese only the shortcuts and the typing tips say, which comes with them rather
  // than in the first load: what it measures with them plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, the shortcuts when they first open',
    'packages/react/dist/shortcuts-chunk.js',
    '3.05 kB',
    'packages/react/dist/index.js',
  ),
  // With what reads typed days for "@" (editor-core's ./date-query, measured as that entry): what it
  // measures plus about 0.3 kB.
  chunk(
    '@codertapsu/editor-react, the suggestion list when an editor first takes focus',
    'packages/react/dist/mobile/suggestion-list.js',
    '7.3 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, chip states when the first chip needs them, beside the above',
    'packages/react/dist/editor/reference-states.js',
    '0.45 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the pictures under chips when the first chip has one',
    'packages/react/dist/editor/chip-pictures.js',
    '1.75 kB',
    'packages/react/dist/index.js',
  ),
  // With the Vietnamese only its notices say: what it measures with it plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, a to-do and its task in step when the first such task is drawn',
    'packages/react/dist/editor/own-todos.js',
    '2.35 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the chip row when the dock first offers one',
    'packages/react/dist/mobile/chip-row.js',
    '0.95 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, chip search and date sheet when first wanted',
    'packages/react/dist/chip-flows.js',
    '3.7 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, a pasted link to a chip when first pasted',
    'packages/react/dist/editor/link-chips.js',
    '2.35 kB',
    'packages/react/dist/index.js',
  ),
  // Beside editor-render's link-previews.
  chunk(
    '@codertapsu/editor-react, link cards when the first link alone on its line is there',
    'packages/react/dist/editor/draw-link-cards.js',
    '1.45 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, Markdown when first used',
    'packages/react/dist/editor/markdown-actions.js',
    '2.75 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the Info sheet when it first opens',
    'packages/react/dist/mobile/counts-sheet.js',
    '0.85 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the status line as a note opens',
    'packages/react/dist/counts-line.js',
    '0.7 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    "@codertapsu/editor-react, a limit's counter as the text nears it",
    'packages/react/dist/counts-limit.js',
    '0.75 kB',
    'packages/react/dist/index.js',
  ),
  // The find bar measured 4.39 kB as it landed. Finding while a word is still composed, showing a match
  // in a wide table and scrolling at once in a box that scrolls smoothly take it to 4.83 kB, and a ref
  // that React 18 takes too to 5.11 kB: raised to that plus about a quarter of a kilobyte.
  chunk(
    '@codertapsu/editor-react, the find bar when it first opens',
    'packages/react/dist/find-bar.js',
    '5.35 kB',
    'packages/react/dist/index.js',
    { entry: ['index'] },
  ),
  chunk(
    '@codertapsu/editor-react, the replace row when Replace is first pressed',
    'packages/react/dist/find-replace-row.js',
    '1.2 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, sending files with the first file that goes',
    'packages/react/dist/upload-engine.js',
    '11.6 kB',
    'packages/react/dist/index.js',
  ),
  // What runs a host's to-do action (the line it is given, the to-do followed, the chip it gives
  // back, its notices), with the wait for a composed word it shares with a pasted link's chip, loaded
  // as the action buttons first show in a to-do. With the Vietnamese only its notices say, which
  // comes with it rather than in the first load: what it measures with them plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, to-do actions when their buttons first show',
    'packages/react/dist/editor/todo-actions.js',
    '2.1 kB',
    'packages/react/dist/index.js',
  ),
  // With the Vietnamese only its notices say: what it measures with it plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, a recording turned into text when first asked for',
    'packages/react/dist/editor/transcribe.js',
    '1.75 kB',
    'packages/react/dist/index.js',
  ),
  chunk(
    '@codertapsu/editor-react, the voice recorder when it first opens',
    'packages/react/dist/mobile/voice-sheet.js',
    '3.15 kB',
    'packages/react/dist/index.js',
  ),
  // With the Vietnamese only it says, which comes with it rather than in the first load: what it measures
  // with it plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, the sheet that crops and draws when it first opens',
    'packages/react/dist/mobile/picture-sheet.js',
    '4.7 kB',
    'packages/react/dist/index.js',
  ),
  // AI help's sheet, with what writes its input and puts its answer in, and the Vietnamese only it
  // says, which comes with it rather than in the first load: 6.10 kB when it came, so a budget of
  // that plus about 0.25 kB.
  chunk(
    '@codertapsu/editor-react, AI help when it first opens',
    'packages/react/dist/mobile/ai-sheet.js',
    '6.35 kB',
    'packages/react/dist/index.js',
  ),
  // The template sheet with its preview, and what reads a template and puts it in, with the Vietnamese
  // only they say, which comes with them rather than in the first load: what it measures with them plus
  // about 0.25 kB. What a kept note loses of itself, its own tasks now too, takes it to 4.88 kB.
  chunk(
    '@codertapsu/editor-react, templates when they first open',
    'packages/react/dist/mobile/template-sheet.js',
    '5.1 kB',
    'packages/react/dist/index.js',
  ),
  // With the places of commented passages in the shared document, which take it to 1.02 kB.
  entry('@codertapsu/editor-react/collab', 'packages/react/dist/collab.js', '1.3 kB'),
  // For a page without an editor: what it adds once the main entry is in, which it needs for the editor a comment
  // is written in.
  chunk(
    '@codertapsu/editor-react/comments, beside the main entry',
    'packages/react/dist/comments.js',
    '6 kB',
    'packages/react/dist/index.js',
  ),
  entry('@codertapsu/editor-react/prettier, first load', 'packages/react/dist/prettier.js', '1 kB', {
    entry: ['index'],
  }),
  entry('@codertapsu/editor-react/prettier, with what it loads later', 'packages/react/dist/prettier.js', '550 kB'),
  // A document's stored chips are drawn in its first paint, and an upload's card the moment its file
  // is picked, pasted or dropped, so their styles are in the stylesheet, not in a chunk: raised with
  // each, to what it measures with them plus about 0.5 kB. A sound file's button and its line of status
  // take it to 11.53 kB. Link cards and the sheet that crops and draws take it to 12.16 kB, and the comments
  // to 12.62 kB.
  stylesheet('@codertapsu/editor-react/editor.css', 'packages/react/dist/editor.css', '13.1 kB'),
];
