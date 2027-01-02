# Contributing

Thank you for helping. Small fixes can go straight to a pull request; for anything larger, open an
issue first so we can agree on the shape.

## Set up

Node 22.14 or later (`.nvmrc` has the version CI uses) and pnpm, at the version `packageManager` in
`package.json` names:

```sh
pnpm install
```

| Command               | What it does                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm test`           | Every package's Vitest specs, against the sources (no build)                                  |
| `pnpm run typecheck`  | Every package and app, strict                                                                 |
| `pnpm run build`      | core, then render, then react, into each package's `dist/`                                    |
| `pnpm run consumers`  | Installs the built packages in clean projects and checks them (see [consumers](consumers))    |
| `pnpm run playground` | The demo site on http://localhost:5173, from the built packages: build them first             |
| `pnpm run e2e`        | Builds the playground and tests its pages in Chromium and WebKit, as a desktop and as a phone |
| `pnpm run size`       | What each built entry adds to an app, against its budget in `.size-limit.mjs`                 |
| `pnpm run format`     | Prettier, 120 columns                                                                         |
| `pnpm run lint`       | ESLint, with type-aware rules; CI allows no warnings                                          |
| `pnpm run icons`      | Redraws the icons from the Material Symbols font                                              |
| `pnpm changeset`      | Describes your change for the next release (see below)                                        |

The end-to-end tests need Playwright's browsers, once:
`pnpm --filter e2e exec playwright install chromium webkit`. They drive the playground's built pages,
so run `pnpm run build` after changing a package. The phone projects tap with a finger in Chromium.
WebKit's phone presses with the mouse: its emulated tap sends no click after a prevented `pointerdown`,
though Safari on an iPhone does.

## Changes

- One logical change per commit, with a [Conventional Commits](https://www.conventionalcommits.org)
  message: `fix(react): keep the caret in a table cell after an undo`.
- Every behaviour change comes with a test that fails without it.
- A change that users of the packages will notice needs a changeset: run `pnpm changeset` and
  describe it in a sentence or two. The three packages share one version.

## Rules the code keeps

- **Phone keyboards first.** No text logic runs on key presses: input methods compose words in
  the document, so suggestions and shortcuts read the document, never key codes. Test a new
  trigger with composed input, not only with typed keys.
- **The schema only grows.** A new node or attribute goes into a new schema version, with its
  older form in `lowerDoc`. Nothing is renamed or removed.
- **Nothing unsafe reaches the page.** Links and media go through editor-core's URL checks, and
  the read view's markup stays class-based: no inline style, handler, `data-*` or form control.
- **One copy of ProseMirror and Yjs.** Tiptap's packages are peers, never bundled.
- **Exact versions.** Every dependency is an exact version, also those the packages bring along. Only
  peers are ranges: the app chooses them, and has one copy of each. Some are not the newest on purpose:
  `typescript` is 6.0 at the root, for ESLint alone (typescript-eslint takes nothing later), and 7 in
  every package and app; `@types/node` follows the Node in `.nvmrc`; of the consumer projects, one keeps
  Sass 1, which Vite still asks for, and one the oldest versions the peers allow.
- **A new ProseMirror is tried, not only tested.** A new install takes the newest one Tiptap's ranges
  allow, whatever the lock file here says. Compare what keys, pastes and inserts do with both.
- **Accessible on touch and keyboard.** Targets are 44px or more, focus shows with
  `:focus-visible`, and every control has a name.
- **Themeable.** Colors, radii and layers use `--ze-*` custom properties, each with a default where
  it is used.
- **Both languages.** Every string goes in the Vietnamese and the English catalog, Vietnamese first.
  A string that only a part loaded later says (a sheet in a chunk of its own) goes in that part's own
  Vietnamese table, which its loader adds as the chunk arrives (`addEditorWords`), so that the first
  load does not carry it; `catalog.spec.ts` says which table each string belongs in.

## Releases

Merging to `main` updates a "chore: release packages" pull request from the pending changesets.
Merging that one publishes the packages to npm from GitHub Actions, with provenance, once a
maintainer approves the run's `npm` environment.
