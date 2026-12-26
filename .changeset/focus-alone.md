---
'@codertapsu/editor-react': patch
---

An editor that takes the focus as it opens keeps its text on a phone and in Safari, whatever that ends with. One that
ended with a list, a picture or a table, made elsewhere, broke ("Applying a mismatched transaction"). The focus alone no
longer counts as a change either: an empty line after such an end comes with the first real one.
