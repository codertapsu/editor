---
'@codertapsu/editor-render': minor
---

The read view's pictures, a carousel's slides among them, open in a full-screen picture viewer with zoom, swipes and keys between pictures, and Back to close it. Its code loads on the first picture opened, as a chunk named `image-viewer` for webpack, so that a page with the editor too loads it once, and `@codertapsu/editor-render/image-viewer` opens it directly. `RichContentTexts` gains seven words for the viewer, so a host that writes its own texts adds them.
