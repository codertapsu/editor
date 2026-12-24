/**
 * Whether focus may go back to `target` after a wait the person did not have
 * to sit through, such as a tool's code that could not load (Info, version
 * history, the find bar): only while nothing else has taken it meanwhile. So
 * nothing has focus (the page's body has it, or in some browsers nothing at
 * all), or `target` already does, which taking it again leaves as it is.
 * Someone who went on to another field while the code was on its way, the
 * page's title say, keeps it, and what they type there stays there.
 */
export function focusFree(target: Element): boolean {
  const { activeElement, body } = target.ownerDocument;

  return activeElement === null || activeElement === body || target.contains(activeElement);
}

/** The kinds of input nothing is typed into. */
const NOT_TYPED = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/**
 * Whether the person is in a field of the page's own, its title say: what
 * they type is meant for it, whatever opens meanwhile. A button they pressed
 * is none, nor is another editor, which they leave for this one.
 */
export function inField({ activeElement }: Document): boolean {
  return (
    activeElement instanceof HTMLTextAreaElement ||
    activeElement instanceof HTMLSelectElement ||
    (activeElement instanceof HTMLInputElement && !NOT_TYPED.has(activeElement.type))
  );
}
