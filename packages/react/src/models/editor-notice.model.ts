import type { NoticeAction } from './notice-action.model.js';

/**
 * A line under the editor ("Đang tải lên…"). `undo`: it offers Undo, the
 * dock's command, until this person's next change, as after a block was
 * deleted or pasted Markdown took its structure; `action`: it offers another
 * button (NoticeAction).
 */
export interface EditorNotice {
  text: string;
  undo: boolean;
  action?: NoticeAction;
}
