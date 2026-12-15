# Consumers

Projects that use the packages as an app would. `pnpm run consumers` packs the packages, copies each
project to a folder outside the workspace, installs it with npm from the packed tarballs (what the
registry would serve), and runs its `check` script. Build first; `pnpm run consumers node` checks one
project, and `--keep` keeps the folders.

| Project           | What it checks                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `node`            | Every entry on Node, as ES modules and through `require`: documents converted and drawn without a DOM, a Y.Doc round trip, the editor imported on a server. The types under TypeScript 6, `nodenext` and `bundler` |
| `vite-react19`    | The READMEs' React use, `mountEditor` and the read view, built by Vite with React 19, the newest Tiptap 3 and TypeScript 7, without the optional collaboration packages. The read view's Sass with `$scope`        |
| `webpack-react18` | The same in plain JavaScript, built by webpack 5 with React 18.2 and the oldest Tiptap the packages allow. The editor's Sass with `$host`, in a layer                                                              |

Each install must hold one copy of each package an app has to share: ProseMirror, Tiptap, Yjs and
React. Dependencies are the newest at least a day old, as the workspace's `minimumReleaseAge` keeps
them. Before installing, the script checks that the READMEs' install lines and every project name each
peer the packages require.

A project names the packages as `file:../packs/<name>.tgz`, which only resolves in the folder the
script builds: install it there, not here.
