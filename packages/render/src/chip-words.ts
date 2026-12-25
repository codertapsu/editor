/** By the element that shows it, the label a chip was stored with. */
const stored = new WeakMap<Element, string>();

/**
 * Keeps what a chip is called in the document while it shows what it is
 * called now (liveChips), for what reads the document's words off the page
 * (commentMarks): an editor reads the stored ones.
 */
export function keepWords(label: Element, words: string): void {
  stored.set(label, words);
}

export const storedWords = (label: Element | null): string | undefined => (label ? stored.get(label) : undefined);
