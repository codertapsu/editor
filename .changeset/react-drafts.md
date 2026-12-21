---
'@codertapsu/editor-react': minor
---

Drafts. With `draft={{ key }}`, what is typed is kept in the host's `storage` until `handle.clearDraft()` is called, so a reload, or a WebView the system closed in the background, loses nothing. The next editor with the same key offers it back: an empty one takes it at once, with a notice whose button discards it (Undo brings it back), and one holding other words offers it with a Restore button. A draft nobody touches expires after `ttlDays` (7 by default). `EditorHost.storage` may now have `removeItem`, which drafts use to drop what they no longer need. A shared document keeps no draft.
