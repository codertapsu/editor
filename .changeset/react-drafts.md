---
'@codertapsu/editor-react': minor
---

Drafts. With `draft={{ key }}`, what is typed is kept in the host's `storage` until `handle.clearDraft()` is called, so a reload, or a WebView the system closed in the background, loses nothing. The next editor with the same key offers it back. An empty one takes it at once, with a notice whose button discards it (Undo brings it back). One holding other words offers it above the text, with Restore and Discard, until the offer is answered. `discardDraft(storage, key)` drops a draft with no editor mounted (a composer that closed on Send), and `discardDrafts(storage, { keyPrefix })` drops a person's drafts on sign-out. A draft nobody touches expires after `ttlDays` (7 by default). The key is read once; a key changed later is ignored, with a warning in the console. `EditorHost.storage` may now have `removeItem`, which drafts use to drop what they no longer need. A shared document keeps no draft.
