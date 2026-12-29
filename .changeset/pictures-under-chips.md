---
'@codertapsu/editor-render': minor
'@codertapsu/editor-react': minor
---

A chip that stands alone on its line shows a picture of what it points at under it, where the host's `resolve` says there
is one (`picture: { src, width, height }`): a drawing as it is now, say, in the editor, in the read view
(`enhanceRichContent`) and on paper (`printRichContent`, which takes `references` for it). In a sentence, a list or a
table a chip is only its name, as before, and the document stores the chip alone either way.
