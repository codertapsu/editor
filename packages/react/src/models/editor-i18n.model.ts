/**
 * The reader's language, for the editor's own words (its vi and en
 * catalogs). `locale` gives it now, e.g. "vi" or "en-US": the editor speaks
 * Vietnamese for Vietnamese and English for any other. `subscribe` calls
 * `onChange` after every change of language and returns how to stop.
 */
export interface EditorI18n {
  locale(): string | null | undefined;
  subscribe(onChange: () => void): () => void;
}
