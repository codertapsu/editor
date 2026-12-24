---
'@codertapsu/editor-react': minor
---

`mentions.onPick(person)` is called once a person chosen from the "@" list is in the text, or a person's chip is
changed to another. What it gives back, `{ text, label, run }`, is offered under the editor, on a phone in a bar over
the keyboard: to share a note with someone who cannot open it yet, say. What `run` gives back is said next.

On a computer, a line under the editor that has a button (Undo, Discard, an offer) stays in sight at the bottom of
the screen while the end of a long text is further down.
