# @codertapsu/editor-core

The framework-free half of Zira's single-surface editor (ProseMirror via Tiptap 3),
the replacement for the Yoopta-based editor. It holds what the client editors and
the server must agree on, and nothing that needs a browser:

| Module                | What it does                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------- |
| `schema/`             | The document schema: Tiptap extensions for every node and mark, `SCHEMA_VERSION`, the embed allowlist          |
| `envelope`            | How rich documents are stored (`{ format: 'zdoc', v, schema, doc }`) and `detectFormat` for every legacy shape |
| `convert/yoopta-json` | Yoopta content → a document in this schema, with a report of what was simplified or dropped                    |
| `convert/sanitize`    | `toValidDoc`: the gate every document passes before an editor, renderer or the Yjs binding sees it             |
| `render/`             | `docToHtml` (static, escaped, Yoopta-readable mentions), `docToText`, `docMentionIds`                          |
| `profiles`            | What the UI offers to insert on comments, descriptions and notes                                               |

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
  environment to keep it that way.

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
