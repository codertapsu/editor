---
'@codertapsu/editor-react': minor
---

The editor ships its English once. It was in a table of every key (`i18n/en.ts`) and again beside each key where the editor asks for a word; it now comes from the latter alone, which a spec keeps the same as the table, and that takes 2.4 kB, brotli-compressed, off the editor's first load. Nothing the editor says changes. `editorWord('en', key)` now gives only the read view's words in English, and `undefined` for the editor's own keys: an app that asks it for one of those passes its own English beside the key, as the editor's code does. Its Vietnamese is as before.
