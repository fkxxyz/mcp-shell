import assert from "node:assert/strict";
import test from "node:test";
import { KEY_NAMES, keyToBytes } from "../src/terminal/keys.js";
import { AnsiCleaner, Transcript } from "../src/terminal/transcript.js";

test("cleaner removes CSI, OSC (BEL and ST), charset and two-character escapes", () => {
  const cleaner = new AnsiCleaner();
  const raw = "\x1b[1;31mred\x1b[0m \x1b]0;title\x07ok \x1b]8;;http://x\x1b\\link\x1b(B\x1b=\x1b[?2004hend\x1b[2K";
  assert.equal(cleaner.push(raw), "red ok linkend");
});

test("cleaner normalizes carriage returns", () => {
  const cleaner = new AnsiCleaner();
  assert.equal(cleaner.push("a\r\nb\r\r\nc\rd\n"), "a\nb\ncd\n");
});

test("cleaner holds escapes split at every byte boundary until they complete", () => {
  const raw = "x\x1b[1;31mred\x1b]0;t\x07\x1b(By\x1b\\z";
  for (let cut = 0; cut <= raw.length; cut++) {
    const cleaner = new AnsiCleaner();
    assert.equal(cleaner.push(raw.slice(0, cut)) + cleaner.push(raw.slice(cut)), "xredyz", `cut at ${cut}`);
  }
});

test("cleaner drops a malformed or oversized partial escape instead of holding it forever", () => {
  const cleaner = new AnsiCleaner();
  assert.equal(cleaner.push("a\x1b[\x01b"), "a\x01b");
  assert.equal(cleaner.push(`\x1b]${"x".repeat(5_000)}`), "");
  assert.equal(cleaner.push("visible"), "visible");
});

test("transcript decodes UTF-8 split across chunks", () => {
  const transcript = new Transcript();
  const bytes = Buffer.from("héllo 你好 😀\n");
  for (const byte of bytes) transcript.append(Buffer.from([byte]));
  assert.equal(transcript.slice(0), "héllo 你好 😀\n");
});

test("transcript keeps stable absolute offsets and drops old text beyond its bound", () => {
  const transcript = new Transcript(10);
  transcript.append(Buffer.from("0123456789"));
  assert.equal(transcript.start, 0);
  transcript.append(Buffer.from("abcde"));
  assert.equal(transcript.start, 5);
  assert.equal(transcript.end, 15);
  assert.equal(transcript.slice(0), "56789abcde");
  assert.equal(transcript.slice(7, 12), "789ab");
  assert.equal(transcript.indexOf("abc", 0), 10);
  assert.equal(transcript.indexOf("012", 0), -1);
});

test("delivery cursor advances on consume and survives truncation", () => {
  const transcript = new Transcript(10);
  transcript.append(Buffer.from("hello"));
  assert.equal(transcript.cursor, 0);
  assert.equal(transcript.consume(), "hello");
  assert.equal(transcript.cursor, 5);
  assert.equal(transcript.consume(), "");

  transcript.append(Buffer.from("0123456789abc"));
  assert.equal(transcript.start, 8);
  assert.equal(transcript.cursor, 8, "the cursor never points at dropped text");
  assert.equal(transcript.consume(), "3456789abc");
});

test("transcript flushes an incomplete trailing multibyte character on finish", () => {
  const transcript = new Transcript();
  transcript.append(Buffer.from([0xe4, 0xbd]));
  assert.equal(transcript.end, 0);
  transcript.finish();
  assert.equal(transcript.slice(0), "\ufffd");
});

test("keys map names, control letters and single literal characters", () => {
  assert.equal(keyToBytes("Enter"), "\r");
  assert.equal(keyToBytes("Tab"), "\t");
  assert.equal(keyToBytes("Esc"), "\x1b");
  assert.equal(keyToBytes("Space"), " ");
  assert.equal(keyToBytes("Backspace"), "\x7f");
  assert.equal(keyToBytes("Up"), "\x1b[A");
  assert.equal(keyToBytes("PageDown"), "\x1b[6~");
  assert.equal(keyToBytes("C-c"), "\x03");
  assert.equal(keyToBytes("C-D"), "\x04");
  assert.equal(keyToBytes("y"), "y");
  assert.equal(keyToBytes("你"), "你");
  assert.equal(keyToBytes("😀"), "😀");
});

test("keys reject unknown names, empty strings and multi-character literals", () => {
  for (const key of ["", "enter", "F1", "ab", "C-1", "C-cc", "toString", "constructor"]) {
    assert.equal(keyToBytes(key), undefined, key);
  }
  assert.ok(KEY_NAMES.includes("C-<letter>"));
});
