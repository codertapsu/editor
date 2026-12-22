---
'@codertapsu/editor-core': minor
'@codertapsu/editor-render': patch
'@codertapsu/editor-react': patch
---

`chipAsText(attrs)` says a chip as text, the one way every reader now says it: a person as `@` and the name, a task or a note as its title alone, a day as its label, else the day itself, and a kind an app has of its own as `@` and its label. A chip with no label says its id. `docToText` and `docTodos`, Markdown written with `chips: 'text'` (and a chip that `'link'` cannot write as a link), the read view's `plainText` and its table of contents, an editor's `getText()` and plain-text copy, the words a repair keeps of a chip it cannot keep, and the editor's own table of contents, outline and Markdown file names all use it. A task or a note is no longer written with an "@", and a chip with no label no longer comes out as a lone "@", or as nothing. The editor draws a person's chip with no label by its id. Stored HTML is unchanged.
