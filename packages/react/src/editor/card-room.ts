/**
 * The blocks a line in which stays one line, whatever stands alone on it: a
 * list of links or chips stays a list, and a table keeps its shape. As in the
 * read view (linkAloneIn, chip-line).
 */
export const NO_ROOM: ReadonlySet<string> = new Set(['listItem', 'taskItem', 'tableCell', 'tableHeader']);
