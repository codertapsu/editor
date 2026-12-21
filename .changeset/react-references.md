---
'@codertapsu/editor-react': minor
'@codertapsu/editor-render': minor
---

References: chips that link a task, a note or a day. `EditorHost.references` lends a provider for tasks and one for notes (`search`, and an optional `resolve`), and `EditorHost.openReference` opens what a chip points at. `#` lists tasks (`# `, `## ` and `### ` still make headings), `[[` lists notes, and `@` lists days after people; "Link a task", "Link a note" and "Date" in the "+" sheet and the "/" menu do the same without a trigger, a day through the browser's own date picker. A chip is editor-core's `mention` of kind `task`, `note` or `date`, so stored HTML and text are unchanged; a day stores its date with its year. With `resolve`, a chip shows its title and status now (done, closed, "No access"), batched, cached and never written into the document. A tap or a click on a chip brings up its row: Open, Change and Remove. The read view draws each chip by its kind, with its icon and its stored label (`zdoc-mention--task`, `--note`, `--date`), and its plain text reads a chip without "@".
