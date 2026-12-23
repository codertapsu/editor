---
'@codertapsu/editor-react': patch
---

`onPendingUploadsChange(count, failed)` also says how many of the files on their way failed, and is
told when only that changes: an upload that fails, and one sent again with Retry. A page that holds
its Save back while files are on their way could not tell one still moving from one no waiting brings
in.
