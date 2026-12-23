---
'@codertapsu/editor-react': patch
---

An empty editor shows its placeholder as soon as it takes edits. One made with `ready={false}` or
`readOnly`, and opened later, showed none, also with the caret in it, until something was typed and
deleted again. So did a section's or a step's empty title there. Read-only, and while a value is still
on its way, none shows, as before.

A text emptied at one go, as a page empties the comment it sent, or with Select all and Delete, shows
it at once too, not only once the caret moves.
