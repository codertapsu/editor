# @codertapsu/editor-core

The framework-free half of Zira's single-surface editor (ProseMirror via Tiptap 3),
the replacement for the Yoopta-based editor. It holds what the client editors and
the server must agree on, and nothing that needs a browser:

| Module                 | What it does                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `schema/`              | The document schema: Tiptap extensions for every node and mark, `SCHEMA_VERSION`, the embed allowlist              |
| `envelope`             | How rich documents are stored (`{ format: 'zdoc', v, schema, doc }`) and `detectFormat` for every legacy shape     |
| `convert/content`      | `contentToDoc`: any stored value — envelope, document, Yoopta value, Yoopta HTML, HTML, plain text — as a document |
| `convert/html`         | `yooptaFromHtml` (Yoopta's JSON blob, no DOM needed), `htmlToDoc` (the schema's parse rules), `textToDoc`          |
| `convert/yoopta-json`  | Yoopta content → a document in this schema, with a report of what was simplified or dropped                        |
| `convert/pm-to-yoopta` | `docToYoopta`: a document back to Yoopta, for old clients, rollback and round-trip checks                          |
| `convert/sanitize`     | `toValidDoc`: the gate every document passes before an editor, renderer or the Yjs binding sees it                 |
| `render/`              | `docToHtml` (static, escaped, Yoopta-readable mentions), `docToText`, `docMentionIds`                              |
| `profiles`             | What the UI offers to insert on comments, descriptions and notes                                                   |

`@codertapsu/editor-core/collab`, a separate entry so that readers never load yjs:

| Export                    | What it does                                                                                          |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| `yooptaFromYDoc`          | A note's legacy Yoopta Y.Doc (`blockOrder`, `blockMeta`, `blockContents`) as a Yoopta value           |
| `seedYDoc`, `readYDoc`    | Write a document into an empty Y.Doc's `zdoc` fragment, stamping `SCHEMA_VERSION` in `zmeta`; read it |
| `seedUpdate`              | The seed as a deterministic update: same input and key, same bytes, so a retried migration is a no-op |
| `zdocSchemaOf`, `hasZdoc` | Which schema a Y.Doc was written for; whether it holds zdoc content                                   |

`yjs` and `@tiptap/y-tiptap` are optional peers, needed only by `./collab`.

The React UI that uses it lives in zira-client (`projects/app-ui/src/components/rich-editor`).

## Rules

- **Additive-only schema.** Adding a node, mark or attribute bumps `SCHEMA_VERSION`;
  renaming or removing one is forbidden. The Yjs binding _deletes_ shared content its
  schema cannot build, for every collaborator, so a client older than a document opens
  it read-only instead.
- **One schema everywhere.** `createSchemaExtensions()` only takes options that change
  behaviour (history, table resizing, node views) — never the schema. A test pins this.
- **Untrusted input.** Stored content is converted and rendered through validators:
  links are http(s)/mailto/tel, media http(s) or same-origin, colours plain values,
  embeds rebuilt from (provider, id) through an allowlist. Rendered text and attributes
  are escaped.
- **Node-safe.** Everything here runs without a DOM; the tests run in a `node`
  environment to keep it that way. The one exception is `htmlToDoc`, which takes a
  parser (the platform `DOMParser` by default) and without one reads HTML as text.

## Build and release

```bash
yarn workspace @codertapsu/editor-core build      # dist/cjs (require) + dist/esm (import), tsc only
yarn workspace @codertapsu/editor-core typecheck
yarn vitest run packages/next/core
yarn fork:pack --track zdoc                       # on `next`; see FORK.md "Release tracks"
```

Nothing is bundled. Every `@tiptap/*` package is a peer dependency pinned to an exact
version; install them all in the app at those versions, and keep a single copy of each
ProseMirror package and of Yjs.
