---
'@codertapsu/editor-react': minor
'@codertapsu/editor-render': minor
---

Voice notes: with the host's `voiceNotes` and `upload`, "+" and "/" offer to record one. A sheet shows how long
it is and how loud it is heard; stopped, it can be heard, recorded again or put in, as a file block that plays
where it is. The screen stays on while it records. A call, or on a phone leaving the app, ends it, and what was
said until then is kept.

A sound file has a player under its card in the editor too, as the read view already drew it.
editor-render exports `isAudioFile`, which tells one.
