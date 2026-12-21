/**
 * A search result for a chip: `id` is what the chip stores, `label` what it
 * shows. `detail` is a second line under the label in the list, such as the
 * project a task belongs to.
 */
export interface ReferenceItem {
  id: string;
  label: string;
  detail?: string;
}
