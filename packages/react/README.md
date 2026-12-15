# @codertapsu/editor-react

The editor of [codertapsu/editor](https://github.com/codertapsu/editor): Tiptap 3 on
[editor-core](../core)'s schema, one surface for the mouse and for the on-screen keyboard.

- On a phone, a toolbar docks on the keyboard, with rows for the block the caret is in (text, table,
  media, link, code, callout, section, steps, tabs, carousel). Sheets cover inserting, links, colors,
  emoji, table sizes, alt text and code languages. Every target is 44px or more, and ticking a to-do
  never raises the keyboard.
- With a mouse, the same toolbar sits above the editor. Notes also get a "/" menu and a bubble
  toolbar. Keys cover marks, block types, alignment, links (Mod-K) and moving blocks (Alt+Shift+↑/↓).
- Typed shortcuts work on phone keyboards too: `# `, `- `, `1. `, `[ ] `, `> `, ` ``` `, `---`,
  `**bold**`, `~~strike~~`, `` `code` ``, `==highlight==`.
- `@` mentions and `:` emoji are matched from the document, not from keys, so input methods that
  compose words (Vietnamese Telex and VNI among them) keep working.
- Uploads go through the host. Shared documents work through Yjs, with carets and presence.
- Vietnamese and English are built in.

## Install

```sh
npm install @codertapsu/editor-react @codertapsu/editor-render @codertapsu/editor-core \
  @tiptap/core @tiptap/pm @tiptap/react @tiptap/starter-kit @tiptap/extensions @tiptap/suggestion \
  @tiptap/extension-details @tiptap/extension-highlight @tiptap/extension-list @tiptap/extension-table \
  @tiptap/extension-text-align @tiptap/extension-text-style @tiptap/static-renderer react react-dom
```

React 18 or 19. Tiptap from 3.35.1: keep every `@tiptap/*` package on one version, as Tiptap's
packages require each other's exact version. For shared documents, also `yjs`, `y-protocols`,
`@tiptap/y-tiptap`, `@tiptap/extension-collaboration` and `@tiptap/extension-collaboration-caret`.
For [Beautify](#beautify) with `prettierFormatter`, also `prettier`.

## RichEditor

```tsx
import { SCHEMA_VERSION } from '@codertapsu/editor-core';
import { RichEditor, writeEditorValue } from '@codertapsu/editor-react';
import '@codertapsu/editor-react/editor.css';

export function Notes({ stored, save }: { stored: string; save: (value: string) => void }) {
  return (
    <RichEditor
      defaultValue={stored}
      onChange={(doc) => save(writeEditorValue(doc, SCHEMA_VERSION))}
      placeholder="Write something"
      ariaLabel="Notes"
    />
  );
}
```

It is uncontrolled: `defaultValue` is read once, and every change comes out through `onChange`. The
editor is drawn in an element of class `zre-host`, with `data-read-only` while it is read-only. If it
breaks while drawing, a notice with a Retry button takes its place, and Retry builds it anew from the
last document it reported.

The editor draws in the browser only. With server rendering (Next.js, Remix), render it on the client
alone, as with Next.js's `dynamic(..., { ssr: false })`. Importing the package on a server is safe, and
`writeEditorValue` works there.

| Prop                                                 | What it does                                                                                                                                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defaultValue`                                       | The stored value to start from: a document or its envelope, the editor's HTML, Yoopta HTML or JSON, plain HTML or text                                                              |
| `onChange(doc)`                                      | The document after each change                                                                                                                                                      |
| `profile`                                            | `'note'` (default) offers every block, and on desktop the "/" menu and the bubble toolbar; `'comment'` and `'description'` are composers. Every profile shows what a document holds |
| `host`                                               | What the page lends the editor (below)                                                                                                                                              |
| `mentions`                                           | Whom `@` lists: `{ initialData }`, or `{ fetcher(query) }` to search                                                                                                                |
| `schemaCeiling()`                                    | The newest schema the editor may write; 1 keeps schema 2 out for older readers. Default: the newest                                                                                 |
| `collaboration`                                      | Edit a shared document: see below                                                                                                                                                   |
| `readOnly`, `ready`                                  | `ready={false}` holds editing back without the read-only look, until a shared document's first sync, say                                                                            |
| `placeholder`, `ariaLabel`, `autoFocus`, `className` |                                                                                                                                                                                     |
| `onReady(handle)`                                    | The handle once the editor is built; null once it is gone                                                                                                                           |
| `onFocusChange`, `onEditingChange`, `onLocalEdit`    | Focus; whether the page's bottom bar should make way for the dock; a change made by this person                                                                                     |
| `onError(error, info)`, `onContentError(stop)`       | The editor broke while drawing; a shared document did not fit the schema                                                                                                            |

The handle: `setContent(value)` replaces the document without reporting a change, `getJSON()`,
`focus()`, `blur()`, `insertContent(content)` inserts at the caret, and `changesReached(timeout)`
tells whether a shared document's changes reached the server.

## mountEditor

For a page that is not built with React:

```ts
import { mountEditor } from '@codertapsu/editor-react';

const editor = mountEditor(element, { defaultValue: stored, onChange: (doc) => save(doc) });
editor.handle?.focus(); // the handle comes once the editor is built (onReady)
editor.update({ readOnly: true });
editor.destroy();
```

## The host

Everything the editor needs from the page comes from one object, so the editor reaches no app service
and no global storage. All of it is optional.

```ts
import { prettierFormatter } from '@codertapsu/editor-react/prettier';

const host: EditorHost = {
  upload: async (file) => (await myUpload(file)).url, // without it, a file goes in as a local preview
  maxFileSize: () => 10 * 1024 * 1024,
  acceptedFileTypes: () => ['image/*', 'application/pdf'],
  storage: window.localStorage, // where the recent emoji are kept
  openUrl: (url, kind, fileName) => window.open(url, '_blank', 'noopener'),
  i18n: { locale: () => 'vi', subscribe: (onChange) => () => undefined },
  codeFormatter: prettierFormatter, // without it, code blocks have no Beautify
};
```

Pass it as `host`, or once for many editors with `<EditorHostProvider host={host}>`.

## Beautify

A code block's Beautify button formats its code with the host's `codeFormatter`. Without one, code
blocks have no Beautify. `prettierFormatter`, from the `./prettier` entry, formats JavaScript, JSX,
TypeScript, TSX, JSON, CSS, SCSS, Less, HTML, YAML and Markdown with Prettier 3, an optional peer
that an app using it installs (`npm install prettier`). Prettier loads on the first press, so until
then the entry adds under a kilobyte to the page. Any `CodeFormatter` will do: `canFormat(language)`
says which blocks get the button, and `format(code, language)` formats one.

## Values

`readEditorValue(value)` reads any stored shape as a document, and `writeEditorValue(doc, ceiling)`
writes the editor-core HTML a form stores ('' for a blank document). `isBlankDoc`, `editorPlainText`
and `editorMentionIds` read a document.

## Shared documents

```ts
import { collaborationExtensions } from '@codertapsu/editor-react/collab';

const collaboration = collaborationExtensions({
  doc, // a Y.Doc
  field: 'zdoc',
  provider, // anything with an `awareness`
  user: { id: 'u1', name: 'An', color: '#1d4ed8' },
});

<RichEditor collaboration={collaboration} ready={synced} />;
```

The document then comes from the Y.Doc, and Yjs owns undo. editor-core's `./collab` entry seeds and
reads Y.Docs and watches their schema.

## Styles

`editor.css` is the compiled stylesheet. It has no `@layer`, so an app that layers its styles loads it
into its own. The Sass source ships as `scss/editor.scss`. Set `$host` to draw the editor in your own
element:

```scss
@use 'sass:meta';

@layer components {
  @include meta.load-css('@codertapsu/editor-react/scss/editor', $with: ('host': '.my-editor'));
}
```

Every color, radius, inset and layer is a `--ze-*` custom property with a default where it is used.
Map your theme's tokens to them, on `:root` so the sheets and menus drawn in `<body>` get them too. A
dark theme sets `data-theme="dark"` on `<html>`, for the palette and code colors.

## Lower level

`RichEditorRoot` is the editor without its element, host provider and error boundary, for an app that
brings its own: wrap it in `EditorHostProvider` and an error boundary with `RichEditorErrorFallback`.

## License

MIT. The icons are Google's Material Symbols (Apache-2.0), and Beautify's loader is adapted from
Yoopta-Editor (MIT): see [NOTICE](NOTICE).
