/** Where a picture, a video or an embed may sit (schema 2), as the rows offer it: the start stores none. */
export const MEDIA_ALIGNMENTS = [
  { value: 'left', icon: 'format_align_left', key: 'rich-editor.align-left', label: 'Align left' },
  { value: 'center', icon: 'format_align_center', key: 'rich-editor.align-center', label: 'Align center' },
  { value: 'right', icon: 'format_align_right', key: 'rich-editor.align-right', label: 'Align right' },
] as const;
