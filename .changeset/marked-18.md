---
'@codertapsu/editor-core': minor
---

`./markdown` needs `marked` 18.4 (`~18.4.5`, an optional peer) in place of 17.0. Some Markdown is read more as CommonMark
says: an opening fence on the last line is an empty block of code, tabs before code in a quote count as they should, and a
fence or a numbered list after a quote is outside it.
