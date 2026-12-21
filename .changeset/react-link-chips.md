---
'@codertapsu/editor-react': minor
---

Pasted links as chips: a link to a task or a note, pasted alone as plain text or HTML, becomes its chip. A reference provider's new optional `parseUrl(url)` says which item an address points at; the link goes in as any link does, and once `resolve` says the reader may see the item, and what it is called, it becomes the item's chip, with a notice ("Pasted as a task", "Pasted as a note") whose Undo puts the link back. The link is followed through whatever changes while resolve is out; one edited or removed meanwhile stays a link, as does one without `resolve`, without access or a title, in a code block, or in an editor that stopped taking edits. What makes the chip loads with the first such paste.
