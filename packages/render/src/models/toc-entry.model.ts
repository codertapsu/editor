/**
 * A table of contents' entry: a heading, by its place among the document's
 * headings (the n-th drawn as h1, h2 or h3), its level and its text, with
 * the entries nested under it.
 */
export interface TocEntry {
  index: number;
  level: number;
  text: string;
  children: TocEntry[];
}
