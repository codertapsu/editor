/** A page's window: IntersectionObserver may be missing in an old webview. */
type View = Window & { IntersectionObserver?: typeof IntersectionObserver };

/** This far from the screen counts as near: what comes with a line is there as the reader comes to it. */
const NEAR = '400px';

/**
 * Tells `come` of each of `elements` once, as it comes near the screen, those
 * that come together at once; of all of them right away where the page cannot
 * say. The function returned stops it.
 */
export function nearScreen<E extends Element>(elements: readonly E[], come: (elements: E[]) => void): () => void {
  const Observer = (elements[0]?.ownerDocument.defaultView as View | null | undefined)?.IntersectionObserver;
  if (typeof Observer !== 'function') {
    if (elements.length > 0) {
      come([...elements]);
    }

    return () => undefined;
  }
  const observer = new Observer(
    (entries, self) => {
      const near = entries.filter(({ isIntersecting }) => isIntersecting).map(({ target }) => target as E);
      near.forEach((element) => self.unobserve(element));
      if (near.length > 0) {
        come(near);
      }
    },
    { rootMargin: NEAR },
  );
  elements.forEach((element) => observer.observe(element));

  return () => observer.disconnect();
}
