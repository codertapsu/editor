---
'@codertapsu/editor-react': minor
---

Version history for notes. A host that keeps versions lends them as `EditorHost.history`, a `HistoryProvider` (`list`, `load`, and an optional `checkpoint`), and a note's More options then offers Version history: the versions by day, each with its time, author and reason or name, a version read-only as the read view draws it (so the page loads editor-render's `content.css`), Copy text, "Save this version" with an optional name, and "Restore this version", which asks the host to keep the document first, restores nothing if that fails, and goes in as one undo step with Undo in its notice. Comments and descriptions never offer it, and without `history` nothing shows. `HistoryEntry`, `HistoryProvider` and `HistoryReason` are exported.
