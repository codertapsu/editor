/**
 * What an upload's card says (UploadCard), in the editor's language, for one
 * file. Read again on each language change, so a card drawn in one language
 * says the next one's words at once.
 */
export interface UploadCardWords {
  /** The progress bar's name, which a screen reader says with how far it has got: "Đang tải lên ảnh.jpg…". */
  uploading: string;
  /** While the file is made ready to go, before its upload starts (a photo made smaller): "Đang chuẩn bị…". */
  preparing: string;
  /** Once the upload failed, beside Retry and Remove: "Không tải lên được.". */
  failed: string;
  /** Calls the upload off and takes the card away, while the file is on its way: "Hủy". */
  cancel: string;
  /** Sends the same file again, once it failed: "Thử lại". */
  retry: string;
  /** Takes away the card of a file that did not go: "Bỏ". */
  remove: string;
}
