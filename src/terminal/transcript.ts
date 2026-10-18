/** Maximum number of cleaned characters a transcript keeps. */
export const TRANSCRIPT_LIMIT = 1_048_576;

/** A partial escape sequence longer than this is garbage and is dropped instead of held. */
const MAX_PARTIAL_ESCAPE = 4_096;

const ESC = "\x1b";
const BEL = "\x07";

/**
 * Stateful streaming ANSI cleaner. Removes CSI, string (OSC and friends) and other escape
 * sequences, holds a partial sequence until it completes, and drops every `\r` (so `\r+\n` becomes `\n`).
 */
export class AnsiCleaner {
  private held = "";

  push(text: string): string {
    const input = this.held + text;
    this.held = "";
    let out = "";
    let i = 0;

    while (i < input.length) {
      const esc = input.indexOf(ESC, i);
      out += input.slice(i, esc < 0 ? input.length : esc).replaceAll("\r", "");
      if (esc < 0) break;

      const end = escapeEnd(input, esc);
      if (end === undefined) {
        const partial = input.slice(esc);
        if (partial.length <= MAX_PARTIAL_ESCAPE) this.held = partial;
        break;
      }
      i = end;
    }
    return out;
  }
}

/**
 * Returns the index just after the escape sequence starting at `start`, the index of the next character
 * when the sequence is malformed, or undefined when more input is needed.
 */
function escapeEnd(input: string, start: number): number | undefined {
  const next = input[start + 1];
  if (next === undefined) return undefined;

  if (next === "[") {
    let i = start + 2;
    while (i < input.length && isBetween(input[i], "0", "?")) i++;
    while (i < input.length && isBetween(input[i], " ", "/")) i++;
    if (i >= input.length) return undefined;
    return isBetween(input[i], "@", "~") ? i + 1 : i;
  }

  if ("]PX^_".includes(next)) {
    for (let i = start + 2; i < input.length; i++) {
      if (input[i] === BEL) return i + 1;
      if (input[i] === ESC) {
        if (i + 1 >= input.length) return undefined;
        if (input[i + 1] === "\\") return i + 2;
      }
    }
    return undefined;
  }

  // ESC, optional intermediates (charset designators such as `ESC ( B`), then one final character.
  let i = start + 1;
  while (i < input.length && isBetween(input[i], " ", "/")) i++;
  if (i >= input.length) return undefined;
  return isBetween(input[i], "0", "~") ? i + 1 : i;
}

function isBetween(ch: string, low: string, high: string): boolean {
  return ch >= low && ch <= high;
}

/**
 * The cleaned output of one terminal: a bounded text with absolute offsets and a delivery cursor.
 * Offsets never change when old text is dropped. It has no timers.
 */
export class Transcript {
  private readonly decoder = new TextDecoder("utf-8");
  private readonly cleaner = new AnsiCleaner();
  private text = "";
  private base = 0;
  private delivered = 0;

  constructor(private readonly limit = TRANSCRIPT_LIMIT) {}

  /** Appends raw PTY bytes. */
  append(chunk: Uint8Array): void {
    this.add(this.cleaner.push(this.decoder.decode(chunk, { stream: true })));
  }

  /** Flushes a trailing partial multibyte character once no more bytes will arrive. */
  finish(): void {
    this.add(this.cleaner.push(this.decoder.decode()));
  }

  /** Absolute offset of the oldest retained character. */
  get start(): number {
    return this.base;
  }

  /** Absolute offset just after the newest character. */
  get end(): number {
    return this.base + this.text.length;
  }

  /** Absolute offset of the first undelivered character. */
  get cursor(): number {
    return Math.max(this.delivered, this.base);
  }

  /** Text between absolute offsets, clamped to what is retained. */
  slice(from: number, to = this.end): string {
    return this.text.slice(Math.max(from, this.base) - this.base, Math.max(to, this.base) - this.base);
  }

  /** Absolute offset of the first occurrence of `needle` at or after `from`, or -1. */
  indexOf(needle: string, from: number): number {
    const index = this.text.indexOf(needle, Math.max(from, this.base) - this.base);
    return index < 0 ? -1 : index + this.base;
  }

  /** Returns everything after the delivery cursor and advances the cursor to the end. */
  consume(): string {
    const text = this.slice(this.cursor);
    this.delivered = this.end;
    return text;
  }

  private add(cleaned: string): void {
    if (!cleaned) return;
    this.text += cleaned;
    const excess = this.text.length - this.limit;
    if (excess > 0) {
      let cut = excess;
      const code = this.text.charCodeAt(cut);
      if (code >= 0xdc00 && code <= 0xdfff) cut++;
      this.text = this.text.slice(cut);
      this.base += cut;
    }
  }
}
