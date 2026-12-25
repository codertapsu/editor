---
'@codertapsu/editor-render': minor
'@codertapsu/editor-react': patch
---

The read view's chips say what they point at now, as the editor's do: `enhanceRichContent` takes the host's
`references`, and draws a task's title and state, "No access" where the reader has none, and in the box of a to-do
whether the task made of it is done. With `locale`, a day reads as today has it ("Tomorrow"), and one that has passed
is overdue on a to-do still open. The markup of a chip has its id as a class now (`zdoc-ref-…`), for this to find.

What the providers answered is kept in editor-render's `./reference-states`, which the editor and the read view share.
