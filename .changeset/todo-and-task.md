---
'@codertapsu/editor-react': minor
---

A to-do and the task made of it are done together: where a task's `resolve` says it is the document's `own`, and its
provider has `setDone`, the to-do's box shows the task's status, and ticking it tells the provider, a few seconds later,
so that a slip can be taken back first. Where the provider cannot, the tick goes back, and a notice says why. A
provider's `ticked` hears of each press at once, for a page that is closed before `setDone` was answered.
