import type { DividerVariant, PaletteToken } from '@codertapsu/editor-core';

/** The selected divider, as the dock shows it. Plain values only: compared on every transaction. */
export interface DividerState {
  /** Its line (schema 2): null for solid, the default. */
  variant: DividerVariant | null;
  /** Its color (schema 2): a palette token, null for the default. */
  color: PaletteToken | null;
}
