/**
 * What the outline needs once it is opened, and not before: the panel and
 * the sheet with their list, where the reader is, and going to a heading.
 * A chunk of its own, which useOutline loads the first time More opens the
 * outline (loadOutline): most notes are never outlined, so the editor's
 * first load leaves it out.
 */
export { OutlinePanel } from './desktop/outline-panel.js';
export { currentHeading, goToHeading } from './editor/outline.js';
export { OutlineSheet } from './mobile/outline-sheet.js';
