/**
 * Chords as people read them, from the names the keymaps give them
 * ('Mod-Shift-z'): Apple's symbols on Apple's devices (⇧⌘Z), the keys' names
 * elsewhere (Ctrl+Shift+Z); and as `aria-keyshortcuts` gives them to a screen
 * reader (Meta+Shift+Z, Control+Shift+Z). Mod is ⌘ or Ctrl as the keymaps
 * decide it, by the same test (applePlatform): the keys shown are the keys
 * bound.
 */

/** A modifier, by the name the keymaps give it, as a person reads it: Apple's symbol, and elsewhere its name. */
const MODIFIERS: readonly { name: string; apple: string; other: string; aria: string }[] = [
  // In the order Apple's menus show them (⌃⌥⇧⌘), and Ctrl, Alt, Shift elsewhere.
  { name: 'Ctrl', apple: '⌃', other: 'Ctrl', aria: 'Control' },
  { name: 'Alt', apple: '⌥', other: 'Alt', aria: 'Alt' },
  { name: 'Shift', apple: '⇧', other: 'Shift', aria: 'Shift' },
  { name: 'Meta', apple: '⌘', other: 'Meta', aria: 'Meta' },
];

/** The keymaps' other names for a modifier (prosemirror-keymap's normalizeKeyName): Mod is decided by the platform. */
const ALIASES: Readonly<Record<string, string>> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  c: 'Ctrl',
  alt: 'Alt',
  a: 'Alt',
  shift: 'Shift',
  s: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
  m: 'Meta',
};

/** A key with a name of more than one letter, as a person reads it: a symbol on Apple's devices where its menus show one. */
const KEYS: Readonly<Record<string, { apple: string; other: string }>> = {
  ArrowUp: { apple: '↑', other: '↑' },
  ArrowDown: { apple: '↓', other: '↓' },
  ArrowLeft: { apple: '←', other: '←' },
  ArrowRight: { apple: '→', other: '→' },
  Enter: { apple: '↩', other: 'Enter' },
  Tab: { apple: '⇥', other: 'Tab' },
  Backspace: { apple: '⌫', other: 'Backspace' },
  Delete: { apple: '⌦', other: 'Delete' },
  Escape: { apple: 'Esc', other: 'Esc' },
  Space: { apple: 'Space', other: 'Space' },
};

/**
 * Apple's devices, where the keymaps' Mod is ⌘: prosemirror-keymap's own
 * test (navigator.platform), so that what is shown never differs from what
 * is bound. Elsewhere, and with no navigator, Mod is Ctrl.
 */
export function applePlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iP(hone|[oa]d)/.test(navigator.platform);
}

/** A chord's modifiers, by the names of MODIFIERS, and its key ('Mod-Shift-z': Meta or Ctrl, Shift, and z). */
export function chordParts(chord: string, apple = applePlatform()): { modifiers: ReadonlySet<string>; key: string } {
  // As the keymaps split it: the last part is the key, which may itself be "-".
  const parts = chord.split(/-(?!$)/);
  const key = parts.pop() ?? '';
  const modifiers = new Set<string>();
  for (const part of parts) {
    const name = part.toLowerCase() === 'mod' ? (apple ? 'Meta' : 'Ctrl') : ALIASES[part.toLowerCase()];
    if (name) {
      modifiers.add(name);
    }
  }

  return { modifiers, key: key === ' ' ? 'Space' : key };
}

/**
 * A chord as a person reads it: "⇧⌘Z" on Apple's devices, "Ctrl+Shift+Z"
 * elsewhere. For tooltips ("Bold (Ctrl+B)") and the list of shortcuts.
 */
export function formatKeys(chord: string, apple = applePlatform()): string {
  const { modifiers, key } = chordParts(chord, apple);
  const names = MODIFIERS.filter(({ name }) => modifiers.has(name)).map((modifier) =>
    apple ? modifier.apple : modifier.other,
  );
  const named = KEYS[key];
  const shown = named ? (apple ? named.apple : named.other) : key.toUpperCase();

  return apple ? [...names, shown].join('') : [...names, shown].join('+');
}

/**
 * Chords as `aria-keyshortcuts` takes them (WAI-ARIA): the modifiers by
 * their key values, then the key ("Control+Shift+Z", "Meta+B"), each chord
 * after the other with a space between.
 */
export function ariaKeys(chords: readonly string[], apple = applePlatform()): string {
  return chords
    .map((chord) => {
      const { modifiers, key } = chordParts(chord, apple);
      const names = MODIFIERS.filter(({ name }) => modifiers.has(name)).map(({ aria }) => aria);

      return [...names, key.length === 1 ? key.toUpperCase() : key].join('+');
    })
    .join(' ');
}
