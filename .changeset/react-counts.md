---
'@codertapsu/editor-react': minor
---

Counts. A note shows its words, characters and reading time, counted as editor-core's `docStats` counts them, a text block at a time so that typing counts only the block it changes, at most every 250 ms while the note changes: in a status line under the text with a mouse, and in an Info sheet from More options on touch. A new `characterLimit` prop sets a soft limit on any profile: a counter shows from 80% of it and turns to the error colour over it, never cutting the text, and a screen reader hears it, in words, only when the person's own edit crosses a threshold. The host follows the same count with the new `onCharacterCountChange` prop, and reads it at once with the handle's new `characterCount()`. The status line, the counter and the Info sheet each load as a chunk of their own, where and when they are drawn.
