import { applePlatform, ariaKeys, chordParts, formatKeys } from './key-names.js';

describe('the names of keys', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("takes Mod for ⌘ on Apple's devices and Ctrl elsewhere, as the keymaps do", () => {
    for (const [platform, apple] of [
      ['MacIntel', true],
      ['iPhone', true],
      ['iPad', true],
      ['Win32', false],
      ['Linux x86_64', false],
      ['', false],
    ] as const) {
      vi.stubGlobal('navigator', { platform });
      expect(applePlatform(), platform).toBe(apple);
    }
    expect(chordParts('Shift-Mod-z', true)).toEqual({ modifiers: new Set(['Shift', 'Meta']), key: 'z' });
    expect(chordParts('Mod-Alt-1', false)).toEqual({ modifiers: new Set(['Ctrl', 'Alt']), key: '1' });
    // The key may be "-" itself.
    expect(chordParts('Mod--', false)).toEqual({ modifiers: new Set(['Ctrl']), key: '-' });
  });

  it("shows a chord with Apple's symbols on Apple's devices, in the order its menus use", () => {
    expect(formatKeys('Mod-b', true)).toBe('⌘B');
    expect(formatKeys('Mod-Shift-z', true)).toBe('⇧⌘Z');
    expect(formatKeys('Shift-Mod-z', true)).toBe('⇧⌘Z');
    expect(formatKeys('Mod-Alt-1', true)).toBe('⌥⌘1');
    expect(formatKeys('Alt-Shift-ArrowUp', true)).toBe('⌥⇧↑');
    expect(formatKeys('Ctrl-Alt-Shift-Mod-k', true)).toBe('⌃⌥⇧⌘K');
    expect(formatKeys('Shift-Enter', true)).toBe('⇧↩');
    expect(formatKeys('Shift-Tab', true)).toBe('⇧⇥');
    expect(formatKeys('Mod-/', true)).toBe('⌘/');
  });

  it('shows a chord with the names of the keys elsewhere, joined by +', () => {
    expect(formatKeys('Mod-b', false)).toBe('Ctrl+B');
    expect(formatKeys('Shift-Mod-z', false)).toBe('Ctrl+Shift+Z');
    expect(formatKeys('Mod-Alt-1', false)).toBe('Ctrl+Alt+1');
    expect(formatKeys('Alt-Shift-ArrowDown', false)).toBe('Alt+Shift+↓');
    expect(formatKeys('Shift-Enter', false)).toBe('Shift+Enter');
    expect(formatKeys('Tab', false)).toBe('Tab');
    expect(formatKeys('Mod-Enter', false)).toBe('Ctrl+Enter');
  });

  it('names chords for aria-keyshortcuts by their key values, every chord given', () => {
    expect(ariaKeys(['Mod-b'], true)).toBe('Meta+B');
    expect(ariaKeys(['Mod-b'], false)).toBe('Control+B');
    expect(ariaKeys(['Mod-Shift-z', 'Mod-y'], false)).toBe('Control+Shift+Z Control+Y');
    expect(ariaKeys(['Mod-Shift-z', 'Mod-y'], true)).toBe('Shift+Meta+Z Meta+Y');
    expect(ariaKeys(['Alt-Shift-ArrowUp'], false)).toBe('Alt+Shift+ArrowUp');
    expect(ariaKeys(['Shift-Tab'], true)).toBe('Shift+Tab');
    expect(ariaKeys(['Mod-Alt-0'], false)).toBe('Control+Alt+0');
  });

  it("follows the device's platform when none is given", () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' });
    expect([formatKeys('Mod-b'), ariaKeys(['Mod-b'])]).toEqual(['⌘B', 'Meta+B']);
    vi.stubGlobal('navigator', { platform: 'Win32' });
    expect([formatKeys('Mod-b'), ariaKeys(['Mod-b'])]).toEqual(['Ctrl+B', 'Control+B']);
  });
});
