/**
 * A Storage kept in memory, for specs that hand one to the editor (its host's
 * `storage`) instead of touching the global. With `failing`, every
 * read and write throws, as a full or disabled storage does.
 */
export function memoryStorage(initial: Record<string, string> = {}, failing = false): Storage {
  const items = new Map(Object.entries(initial));
  const check = () => {
    if (failing) {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    }
  };

  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => {
      check();

      return items.get(key) ?? null;
    },
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      check();
      items.set(key, String(value));
    },
  };
}
