---
'@codertapsu/editor-react': patch
---

With the keyboard open, a sheet with a search field (emoji, code languages, the tasks and notes to
link) stays below the status bar. Where the page is drawn under it, as in an app on an iPhone, a long
list took the sheet to 16px below the top of the screen, and its Close button under the clock. It now
keeps clear of `--ze-safe-area-top`, as a full-screen sheet does.
