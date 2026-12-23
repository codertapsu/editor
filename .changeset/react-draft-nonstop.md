---
'@codertapsu/editor-react': patch
---

A draft keeps typing that never pauses. Each change was saved once typing had paused for 800 ms, so a
WebView that closed the page in the middle of a long run of typing, with no event, kept none of it. A
change is now saved 1.5 seconds after it was made at the latest.
