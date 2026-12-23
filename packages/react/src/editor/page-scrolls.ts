/**
 * Whether the page itself scrolls to show what is in `element`, with no box of
 * the app's around it (or itself) that does.
 */
export function pageScrolls(element: HTMLElement): boolean {
  for (let box: HTMLElement | null = element; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight > box.clientHeight && /auto|scroll|overlay/u.test(getComputedStyle(box).overflowY)) {
      return false;
    }
  }

  return true;
}
