---
'@codertapsu/editor-render': minor
'@codertapsu/editor-react': minor
---

Words of a note can be commented on, where the host keeps the comments (`EditorHost.comments`): they are marked in the
text, and their threads are answered, resolved and deleted in a list beside a wide editor, or in a sheet. A passage is
followed as the text changes, and nothing of a comment is in the document, so that a page which only shows it has the
same comments: `mountComments`, from `@codertapsu/editor-react/comments`. editor-render's `./comments` marks passages in
a read view without React.
