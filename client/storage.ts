/** Holds values for this page's life when localStorage is blocked, so a reconnect still knows its token. */
const memory = new Map<string, string>();

/** localStorage that never throws (private mode, blocked storage). */
export const storage = {
  get(key: string): string | undefined {
    try {
      return localStorage.getItem(key) ?? memory.get(key);
    } catch {
      return memory.get(key);
    }
  },
  set(key: string, value: string): void {
    memory.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // keep going without persistence
    }
  },
  remove(key: string): void {
    memory.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      // nothing to remove
    }
  },
};
