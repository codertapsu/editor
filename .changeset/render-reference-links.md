---
'@codertapsu/editor-render': minor
---

A chip can open what it points at in the read view. `renderRichContent(value, texts, { referenceUrl })`,
and `docToDisplayHtml` with the same options, ask the page where a person's, a task's or a note's chip
leads, and draw it as a link there: a tap, the keyboard and a new tab all work. The address is checked
as any link's; without one, and without the option, a chip is drawn as before.
