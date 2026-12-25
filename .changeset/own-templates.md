---
'@codertapsu/editor-react': minor
---

A note can be saved as a template of the person's own, where the host keeps them: `EditorTemplates` takes `save`,
`rename` and `remove`, and a template may be `own`. More options offer "Save as template", with a name to change; what
is kept is made to start from, its to-dos not done and the people in it plain names. The sheet lists the person's own
first, and lets them rename and delete one.

A template's `content` may be left out of the list: with `load`, the host is asked for it as the template is picked.
