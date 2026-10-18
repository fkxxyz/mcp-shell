const NAMED_KEYS: Record<string, string> = {
  Enter: "\r",
  Tab: "\t",
  Esc: "\x1b",
  Space: " ",
  Backspace: "\x7f",
  Up: "\x1b[A",
  Down: "\x1b[B",
  Right: "\x1b[C",
  Left: "\x1b[D",
  Home: "\x1b[H",
  End: "\x1b[F",
  PageUp: "\x1b[5~",
  PageDown: "\x1b[6~",
};

export const KEY_NAMES = [...Object.keys(NAMED_KEYS), "C-<letter>"];

/** Converts one key name, `C-<letter>`, or exactly one literal character to its bytes; undefined if invalid. */
export function keyToBytes(key: string): string | undefined {
  if (Object.hasOwn(NAMED_KEYS, key)) return NAMED_KEYS[key];
  const control = /^C-([a-zA-Z])$/.exec(key);
  if (control) return String.fromCharCode(control[1].toUpperCase().charCodeAt(0) - 64);
  if (Array.from(key).length === 1) return key;
  return undefined;
}
