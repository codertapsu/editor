---
'@codertapsu/editor-react': minor
---

A page can tell when a file is still on its way into the document, to hold its Save back or to ask before it closes: the new `onPendingUploadsChange(count)` prop says how many files are on their way each time the number changes, and the handle's new `pendingUploads()` gives the number at once. Each file counts from the moment its place is held until it is in, called off, removed or refused; a failed one still counts, as it waits for Retry or Remove, and a replacement and a slider's new pictures count until each is in, or not. Taking the editor out ends the count. Files dropped on the editor's toolbar or dock, a little off its text, are now refused there, rather than have the browser leave the page to open them. On a narrow card, as on a phone, a failed upload's Retry and Remove go under its words, so that its reason keeps to one line and its name is no longer cut to a few letters.
