/**
 * What a shortcut makes of the text it is given, where that is a mark or a
 * block: a mark over the words, or a node of this type (with these
 * attributes, where given) that holds them, or, for a node that holds no
 * text such as a divider, that is there. The spec (shortcuts.spec.ts) presses
 * or types every shortcut that says so, and checks it.
 */
export type ShortcutMakes = { mark: string } | { node: string; attrs?: Readonly<Record<string, unknown>> };
