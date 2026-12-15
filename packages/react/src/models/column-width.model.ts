import type { ColumnWidthPreset } from './column-width-preset.model.js';

/** A column's width as the dock shows it; `custom` is any other stored width. */
export type ColumnWidth = ColumnWidthPreset | 'auto' | 'custom';
