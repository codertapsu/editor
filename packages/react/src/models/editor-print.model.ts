/**
 * Asked as somebody chooses to print the document (EditorHost.print), for
 * what the page needs to print it: a promise may first bring in the read
 * view's styles (editor-render's content.css). A rejection prints nothing,
 * and the notice under the editor says so.
 */
export type EditorPrint = () => void | Promise<unknown>;
