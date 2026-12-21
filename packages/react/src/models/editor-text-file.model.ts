/**
 * A file the editor made, for the host to save or share
 * (EditorHost.saveFile): its name with its extension (`Weekly plan.md`), its
 * MIME type (`text/markdown`) and its text.
 */
export interface EditorTextFile {
  name: string;
  type: string;
  text: string;
}
