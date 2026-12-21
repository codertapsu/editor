# editor

A rich-text editor for phones and desktops, on [Tiptap 3](https://tiptap.dev) and ProseMirror. One
editing surface works with the mouse and with the on-screen keyboard. On a phone its toolbar docks
on the keyboard. It is written to keep phone keyboards working, Vietnamese input methods included:
no text logic runs on key presses, and suggestions are matched from the document, never from keys.
Documents are plain JSON with a versioned, additive schema, and a separate read view draws them
without the editor.

**Try it:** [the playground](https://codertapsu.github.io/editor/) has every block, a shared
document and `mountEditor`, built from `main`. Its people and texts are made up, and uploads stay in
your browser.

| Package                                        | What it is                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`@codertapsu/editor-core`](packages/core)     | The schema, storage format and converters (Yoopta, HTML, text, Markdown), with no DOM needed; collaboration helpers for Yjs |
| [`@codertapsu/editor-render`](packages/render) | The read view: a stored document as display HTML, its styles, and the interactive parts (carousels, tabs, code colors)      |
| [`@codertapsu/editor-react`](packages/react)   | The editor: a React component, and `mountEditor` for pages built with anything else                                         |

**Status: 0.x.** The API may change between minor versions until 1.0. The three packages share one
version.

## Use it

```sh
npm install @codertapsu/editor-react @codertapsu/editor-render @codertapsu/editor-core \
  @tiptap/core @tiptap/pm @tiptap/react @tiptap/starter-kit @tiptap/extensions @tiptap/suggestion \
  @tiptap/extension-details @tiptap/extension-highlight @tiptap/extension-list @tiptap/extension-table \
  @tiptap/extension-text-align @tiptap/extension-text-style @tiptap/static-renderer react react-dom
```

Keep every `@tiptap/*` package on one version: Tiptap's packages require each other's exact version.

In React:

```tsx
import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, writeEditorValue } from '@codertapsu/editor-react';
import '@codertapsu/editor-react/editor.css';

<RichEditor
  defaultValue={stored} // a document, its HTML, or plain text
  onChange={(doc) => save(writeEditorValue(doc, SCHEMA_VERSION))}
  placeholder="Write something"
/>;
```

The editor draws in the browser only: with server rendering, render it on the client alone.

Anywhere else (Angular, Vue, Svelte, plain DOM):

```ts
import { mountEditor } from '@codertapsu/editor-react';

const editor = mountEditor(element, { defaultValue: stored, onChange: (doc) => save(doc) });
editor.update({ readOnly: true });
editor.destroy();
```

To show a stored document without the editor:

```ts
import { ENGLISH_TEXTS, renderRichContent } from '@codertapsu/editor-render';
import { enhanceRichContent } from '@codertapsu/editor-render/interactive';
import '@codertapsu/editor-render/content.css';

element.classList.add('zdoc-view');
element.innerHTML = renderRichContent(stored, ENGLISH_TEXTS);
const unwire = enhanceRichContent(element, ENGLISH_TEXTS); // carousels, tabs, videos, a picture viewer
```

## Theme

Every color, radius and layer comes from a `--ze-*` custom property, each with a default where it is
used, so mapping a theme's tokens to them makes the editor follow it. A dark theme also sets
`data-theme="dark"` on `<html>`, for the editor's own palette and code colors. The Sass sources ship
too: `@use "@codertapsu/editor-react/scss/editor" with ($host: ".my-editor")` names the element the
editor is drawn in.

## Develop

```sh
pnpm install
pnpm test             # Vitest, every package
pnpm run typecheck
pnpm run build        # core, then render, then react
pnpm run playground   # every block, a shared document and mountEditor, on the built packages
pnpm run e2e          # the playground in Chromium and WebKit, as a desktop and as a phone
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Report a vulnerability as [SECURITY.md](SECURITY.md) says.

## License

[MIT](LICENSE). The icons come from Google's Material Symbols (Apache-2.0), and Beautify's loader is
adapted from Yoopta-Editor (MIT): see [NOTICE](NOTICE).
