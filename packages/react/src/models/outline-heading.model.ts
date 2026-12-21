/**
 * A heading as the outline lists it (documentHeadings): its level, 1 to 3,
 * and its text, empty when it has none. Where it starts is not kept with it:
 * that moves with every word typed above it, and the list must not.
 */
export interface OutlineHeading {
  level: number;
  text: string;
}
