---
'@codertapsu/editor-react': patch
---

On an iPhone, the text and its toolbar stay in place as the keyboard comes up:

- The toolbar stands on the keyboard wherever the page is scrolled. It lay partly behind it at the end of
  a short page, floated above it or went away while a long text was scrolled, and so did the sheets with
  a search on a page iOS had zoomed.
- The page no longer scrolls up when the caret is in view already.
- The text is 16px there, not 15px. iOS zooms the page for less as the text takes the focus, and never
  back.
- The search in the emoji sheet is 16px there too, not 14px, and the sheet's other words 17px, not 15px. A
  tap in it zoomed the page by 14%, which cut off the sheet's right side, with its Close.
- With `autoFocus`, the first tap puts the caret where the finger is, also on the first page of a web view
  nobody has touched yet. It stayed at the end of the text, and the page went there.
