---
'@codertapsu/editor-core': minor
---

A new entry, `@codertapsu/editor-core/markdown`: `markdownToDoc` reads Markdown (CommonMark and GitHub's flavour, plus highlights) into a valid document, leaving out unsafe links and media and reading a link to `kind:id` as a chip only where its `chips` option lets it in, and `docToMarkdown` writes any stored document as Markdown that reads back as the same document wherever Markdown can say it. It needs `marked` 17.0, a new optional peer.
