---
'@codertapsu/editor-react': patch
---

"Date" works on phones. In "+" and "/", and with Change on a day's chip, it opened the browser's date
picker through `showPicker()` on an unseen field. An iPhone does nothing when a date field is asked so,
nor does Android for one that has just been made, and neither says so: nobody could choose a day. It now
opens a sheet that asks nothing of the browser: today, tomorrow and next week's Monday side by side, each
with its day written out, and under them a month's calendar of the editor's own for any other day. One
press puts a day in. With a keyboard the calendar is a grid of dates: the arrows, Home, End, PageUp and
PageDown move in it.
