---
'@codertapsu/editor-react': patch
---

The selection toolbar no longer asks an editor that is already destroyed whether its text has focus. Tiptap's menu could still ask, a moment after the editor last took focus, and in a test whose page was gone by then the question failed the run.
