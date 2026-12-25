---
'@codertapsu/editor-core': minor
'@codertapsu/editor-render': minor
'@codertapsu/editor-react': minor
---

Chips link events, projects and drawings too, each through a provider of its own (`references: { event, project,
drawing }`), with its icon and its words in the editor and the read view. `[[` lists notes and all of them together,
each kind with a fair share of the places; "+" and "/" offer each; and a link to one pasted alone becomes its chip.

editor-core exports the kinds (`REFERENCE_KINDS`, `isReferenceKind`, `ReferenceKind`), and `chipAsText` says an event,
a project or a drawing as its title alone, as it says a task: before, as "@" and the title.
