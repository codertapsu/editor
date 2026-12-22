---
'@codertapsu/editor-react': patch
---

Fixes to where "+" and "/" put a block in, for every block, not only templates. A block asked for from an empty collapsible section's title goes after the section, where it used to split the section in two. On a shared document, an insert from "/" that finishes later (a chip, an emoji, a table, an embed, an upload) still takes out what was typed after "/" when a collaborator changed the same top-level block meanwhile, which replaced the block whole and left it behind.
