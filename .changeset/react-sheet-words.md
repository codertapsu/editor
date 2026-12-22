---
'@codertapsu/editor-react': patch
---

The Vietnamese words that only version history, the keyboard shortcuts and the typing tips say now come with each sheet's code, which loads the first time the sheet opens, and are no longer in the editor's first load, which is 0.5 kB smaller, brotli-compressed. Nothing the editor says changes. `editorWord('vi', key)` gives one of those words once its sheet's code is in, and `undefined` before.
