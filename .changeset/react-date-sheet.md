---
'@codertapsu/editor-react': patch
---

"Date" works on an iPhone. In "+" and "/", and with Change on a day's chip, it opened the browser's
date picker through `showPicker()`, which does nothing there for a date and throws nothing, so nobody
could choose a day. It now opens a small sheet: today, tomorrow and next week's Monday at once, each
with its day written out, and a date field for any other, which the person opens. That day goes in with
the button beside it, never as the field reports it: an iPhone's calendar reports one as it opens on an
empty field, and one more with each day touched.
