/**
 * The name of the file a line of text points to: a path's last part, on
 * any system ("/home/…/a.png", "C:\…\a.png"), a file URL's, its escapes
 * read ("file:///…/a%20b.png" is "a b.png"), or the line itself, without the
 * quotes a path may come in.
 */
function pointsTo(line: string): string {
  let path = line.replace(/^"(.*)"$/, '$1');
  if (/^file:\/\//i.test(path)) {
    try {
      path = decodeURIComponent(new URL(path).pathname);
    } catch {
      return path;
    }
  }

  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
}

/**
 * Whether `text` says nothing but the names of `files`, or their paths,
 * one on each line: what a file manager puts on the clipboard beside the
 * files it copies. Names are compared as Unicode composes them (NFC), so a
 * name a system wrote decomposed ("a" and a separate accent) is the same
 * name. Text with anything else in it (a sentence, the name of some other
 * file) is text someone means to paste. Text with nothing in it says
 * nothing either.
 *
 * In a module of its own, apart from what tells a file's type
 * (file-types.ts): a paste must know at once whether it means its files,
 * so this is in the editor's first load, and what reads the files' types
 * loads with what sends them.
 */
export function onlyNamesOf(text: string, files: readonly File[]): boolean {
  const names = new Set(files.map((file) => file.name.normalize()));

  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .every((line) => names.has(pointsTo(line).normalize()));
}
