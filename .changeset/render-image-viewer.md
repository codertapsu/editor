---
'@codertapsu/editor-render': minor
---

The read view's pictures, a carousel's slides among them, open in a full-screen picture viewer with zoom, swipes and keys between pictures, and Back to close it. A screen reader hears each picture's count and description as it turns, a long caption scrolls with the wheel, and the click that opens the viewer is marked handled (`defaultPrevented`). Its code loads on the first picture opened, as a chunk named `image-viewer` for webpack, so that a page with the editor too loads it once, and `@codertapsu/editor-render/image-viewer` opens it directly. `RichContentTexts` gains seven words for the viewer, so a host that writes its own texts adds them.
