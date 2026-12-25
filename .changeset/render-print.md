---
'@codertapsu/editor-render': minor
'@codertapsu/editor-react': minor
---

A document prints by itself, or is saved as a PDF: `printRichContent(value, { title, texts })` in editor-render's new
`./print` puts its read view on paper under its name, folded sections open and pictures in, with nothing of the page
around it, and needs `content.css`.

With the host's `print`, a note's More options offer "Print or save as PDF", and `handle.print()` does the same from
the host's own menu. `title` is the document's name now, where the page keeps one beside the text.
