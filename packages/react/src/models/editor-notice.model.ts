import type { NoticeAction } from './notice-action.model.js';

/**
 * A line under the editor ("Đang tải lên…"). `undo`: it says a block was
 * deleted, and offers Undo; `action`: it offers another button (NoticeAction).
 */
export interface EditorNotice {
  text: string;
  undo: boolean;
  action?: NoticeAction;
}
