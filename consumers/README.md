# Consumers

Projects that use the packages as an app would. `pnpm run consumers` packs the packages, copies each
project to a folder outside the workspace, installs it with npm from the packed tarballs (what the
registry would serve), and runs its `check` script. Build first; `pnpm run consumers node` checks one
project, and `--keep` keeps the folders.

| Project           | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node`            | Every entry on Node, as ES modules and through `require`: documents converted, drawn and counted without a DOM, text searched, to-dos listed, dates read, a Y.Doc round trip, a Markdown round trip, the editor imported on a server, and `./prettier` without Prettier installed. The types under TypeScript 6, `nodenext` and `bundler`                                                                                                                                                                       |
| `vite-react19`    | The READMEs' React use, Beautify with Prettier among it, `mountEditor` and the read view, built by Vite with React 19, the newest Tiptap 3, Prettier 3, TypeScript 7 and the last Sass 1, which Vite still asks for, without the optional collaboration packages. Prettier only in chunks loaded on Beautify's first press. The read view's Sass with `$scope`. Version history's, the shortcuts', the to-do actions', AI help's and the template sheet's own Vietnamese, each only in the chunk that brings it |
| `webpack-react18` | The same in plain JavaScript but without Prettier, built by webpack 5 with React 18.2, the oldest Tiptap the packages allow and Sass 2: webpack fails on an import it cannot resolve, so the build shows that nothing the app uses reaches Prettier. The editor's Sass with `$host`, in a layer. Version history's, the shortcuts', the to-do actions', AI help's and the template sheet's own Vietnamese, each only in the chunk that brings it                                                                |

Each install must hold one copy of each package an app has to share: ProseMirror, Tiptap, Yjs and
React. A project names exact versions; what those ask for in turn, ProseMirror among it, is the newest
at least a day old, as the workspace's `minimumReleaseAge` keeps it: what an app installed today would
get. Before installing, the script checks that the READMEs' install lines and every project name each
peer the packages require.

A project names the packages as `file:../packs/<name>.tgz`, which only resolves in the folder the
script builds: install it there, not here.
