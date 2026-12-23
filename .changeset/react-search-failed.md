---
'@codertapsu/editor-react': patch
---

`#` and `[[` say when they could not search. A provider's `search` that rejects, with no connection
say, showed nothing at all, as one that finds nothing does, so nobody could tell the two apart. A
quiet line now says it in the list's place once something was typed after the sign, a screen reader
hears it, Escape puts it away, and the next letter asks again. The search sheet of "+" and of a chip's
row, which said "Nothing found", says it too.
