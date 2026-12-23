---
'@codertapsu/editor-react': minor
---

`handle.clearDraft()` keeps an older draft that is offered ("You have an unsaved draft.") and not answered yet: it
is not what was sent, so it stays, and is offered until it is answered, in this editor or the next. Before, a Save
of anything else threw it away unseen. `discardDraft(storage, key)` still drops whatever is kept: with the editor
still there, call `clearDraft()` alone.
