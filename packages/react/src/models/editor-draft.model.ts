/**
 * Where the editor keeps what someone types until it is sent
 * (RichEditorProps.draft): one draft per key, on this device.
 */
export interface EditorDraft {
  /**
   * Names the draft: one per thing being written, such as a new comment on
   * an item, a reply, or an item's description. Make it tell apart the
   * people who may use one device, with their user id, say: anyone with the
   * device can read what is kept under it.
   */
  key: string;
  /** Days a draft no one has touched is kept. Default 7. */
  ttlDays?: number;
}
