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
