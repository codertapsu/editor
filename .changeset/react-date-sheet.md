---
'@codertapsu/editor-react': patch
---

"Date" works on phones. In "+" and "/", and with Change on a day's chip, it opened the browser's date
picker through `showPicker()` on an unseen field. An iPhone does nothing when a date field is asked so,
nor does Android for one that has just been made, and neither says so: nobody could choose a day. It now
opens a small sheet: today, tomorrow and next week's Monday at once, each with its day written out, and
a date field for any other, which the person opens. That day goes in with the button beside it, never
as the field reports it: an iPhone's calendar reports one as it opens on an empty field, and one more
with each day touched.
