---
'@codertapsu/editor-core': patch
'@codertapsu/editor-react': patch
---

Words copied off a page go in without the colour that page draws all its text in, which a browser writes beside them: off
a dark page they went in blue, off a light one gray. A colour somebody gave them stays, and one shown by the read view is
taken by its name, so gray stays gray. editor-core exports `isChosenTextColor`, and reads no mark from a `<span>` that
names no colour.
