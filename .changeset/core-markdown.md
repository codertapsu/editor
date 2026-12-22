---
'@codertapsu/editor-core': minor
---

A new entry, `@codertapsu/editor-core/markdown`: `markdownToDoc` reads Markdown (CommonMark and GitHub's flavour, plus highlights) into a valid document, leaving out unsafe links and media and reading a link to `kind:id` as a chip only where its `chips` option lets it in, and `docToMarkdown` writes any stored document as Markdown that reads back as the same document wherever Markdown can say it. With `{ chips: 'text' }`, `docToMarkdown` writes each chip as a reader sees it (`@Name`, or a date chip's label) rather than as a link to `kind:id`, for Markdown that leaves the app. With `{ breaks: true }`, `markdownToDoc` reads each line end inside a paragraph as a line break rather than a space. It needs `marked` 17.0, a new optional peer.
