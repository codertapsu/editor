---
'@codertapsu/editor-react': patch
---

Blocks pasted into a title (a tab's, a step's, a collapsible section's) or into an image slider no longer take it apart:
the first line joins the title and the rest goes under it, and what may not be a slide goes in after the slider. The same
goes for what a host puts in (`handle.insertContent`).

With prosemirror-transform 1.14, which a new install brings along, such blocks were lost instead, a video or a file sent
from an empty slide among them. They stay with every version the peer range allows.
