/**
 * Whether the reader asks for less motion: no video plays by itself, no
 * scroll glides, and the picture viewer neither fades nor glides. Its own
 * module, so that the viewer, loaded by interactive-blocks, asks the same
 * question without importing what loads it.
 */
export function prefersReducedMotion(view: Window): boolean {
  return view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
