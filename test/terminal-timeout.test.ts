import assert from "node:assert/strict";
import test from "node:test";
import { describeTimeout } from "../src/tools/terminal.js";
import { diagnoseTimeout, STOPPED_AFTER_MS, type TimeoutFacts } from "../src/terminal/timeout-diagnosis.js";

// A timeout is most often a prompt that does not match. These tests pin what the model is told, so that a
// wrong prompt is visible instead of looking like a slow program.

const CUSTOM = { source: "\\(gdb\\)> ", custom: true };
const DEFAULT = { source: "[^\\n]", custom: false };

function facts(overrides: Partial<TimeoutFacts> = {}): TimeoutFacts {
  return {
    waitedMs: 10_000,
    timeoutMs: 10_000,
    output: "banner\n(gdb) ",
    silentMs: 9_000,
    defaultMatches: false,
    prompt: DEFAULT,
    streak: 1,
    totalWaitedMs: 10_000,
    ...overrides,
  };
}

const kindOf = (overrides: Partial<TimeoutFacts>) => diagnoseTimeout(facts(overrides)).kind;

test("no output at all is reported as such, whatever the prompt, because nothing could have matched", () => {
  assert.equal(kindOf({ output: "", prompt: CUSTOM, defaultMatches: false }), "no_output");
  assert.equal(kindOf({ output: "\n \n", prompt: CUSTOM }), "no_output");
});

test("output that is still arriving is a busy program, not a wrong prompt", () => {
  assert.equal(kindOf({ silentMs: 100, prompt: CUSTOM, defaultMatches: true }), "still_output");
});

test("a custom prompt that fails where the default rule would match is a probable mismatch", () => {
  assert.equal(kindOf({ prompt: CUSTOM, defaultMatches: true }), "prompt_mismatch");
});

test("a mismatch is not claimed for the default prompt, nor when the default rule does not match either", () => {
  assert.equal(kindOf({ prompt: DEFAULT, defaultMatches: true }), "stalled");
  assert.equal(kindOf({ output: "computing...\n", prompt: CUSTOM, defaultMatches: false }), "stalled");
});

test("the stopped threshold is one second, or half of a shorter wait", () => {
  assert.equal(kindOf({ silentMs: STOPPED_AFTER_MS - 1 }), "still_output");
  assert.equal(kindOf({ silentMs: STOPPED_AFTER_MS }), "stalled");
  assert.equal(kindOf({ timeoutMs: 1_000, silentMs: 499 }), "still_output");
  assert.equal(kindOf({ timeoutMs: 1_000, silentMs: 500 }), "stalled");
});

test("the last line skips trailing blank lines and keeps its end", () => {
  assert.equal(diagnoseTimeout(facts({ output: "a\nb\n\n \n" })).lastLine, "b");
  assert.equal(diagnoseTimeout(facts({ output: "(gdb) " })).lastLine, "(gdb)");
  const long = diagnoseTimeout(facts({ output: `${"x".repeat(2_000)}END` })).lastLine;
  assert.equal(long.length, 500);
  assert.ok(long.endsWith("END"), "the end is kept because that is where a prompt sits");
});

test("a mismatch names the prompt in use, shows where the output stopped, and says how to fix it", () => {
  const text = describeTimeout(diagnoseTimeout(facts({ prompt: CUSTOM, defaultMatches: true })));
  assert.match(text, /^timeout after 10s\. /);
  assert.ok(text.includes('Output stopped 9s ago at the line "(gdb)"'));
  assert.ok(text.includes("does not match your prompt /\\(gdb\\)> /"));
  assert.match(text, /omit it to use the default, then call terminal_send with no input\.$/);
});

test("the quoted line keeps trailing spaces visible and shows the end of a long line", () => {
  const raw = describeTimeout({ ...diagnoseTimeout(facts({ prompt: CUSTOM, defaultMatches: true })), lastLine: "(gdb) " });
  assert.ok(raw.includes('"(gdb) "'));
  const long = describeTimeout({ ...diagnoseTimeout(facts({ prompt: CUSTOM, defaultMatches: true })), lastLine: `${"a".repeat(200)}END` });
  assert.ok(long.includes('"\u2026'));
  assert.ok(long.includes('END"'));
});

test("no output does not blame the prompt", () => {
  const text = describeTimeout(diagnoseTimeout(facts({ output: "", prompt: CUSTOM })));
  assert.match(text, /no output arrived, so there was nothing for the prompt to match/);
  assert.doesNotMatch(text, /does not match/);
  assert.match(text, /Call terminal_send with no input to keep reading\.$/);
});

test("still_output says the program is busy and stalled offers two readings without choosing one", () => {
  assert.match(describeTimeout(diagnoseTimeout(facts({ silentMs: 50 }))), /output was still arriving, so the program is busy/);
  const stalled = describeTimeout(diagnoseTimeout(facts({ output: "computing\n", prompt: CUSTOM })));
  assert.match(stalled, /working silently, or waiting for input with a prompt that does not match/);
  assert.ok(stalled.includes('"computing"'));
});

test("the default prompt is described in words rather than as an expression", () => {
  const text = describeTimeout(diagnoseTimeout(facts({ output: "menu\n" })));
  assert.ok(text.includes("the default prompt (a non-empty last line without a trailing newline)"));
  assert.ok(!text.includes("[^\\n]"));
});

test("the cost of repeated timeouts is stated from the second one on", () => {
  assert.doesNotMatch(describeTimeout(diagnoseTimeout(facts({ streak: 1 }))), /Consecutive/);
  const text = describeTimeout(diagnoseTimeout(facts({ streak: 3, totalWaitedMs: 30_000 })));
  assert.match(text, / Consecutive timeout #3, 30s waited in total\.$/);
});

test("short waits are shown with a decimal", () => {
  assert.match(describeTimeout(diagnoseTimeout(facts({ waitedMs: 2_500, silentMs: 2_000 }))), /^timeout after 2\.5s\./);
  assert.match(describeTimeout(diagnoseTimeout(facts({ waitedMs: 3_000, silentMs: 2_000 }))), /^timeout after 3s\./);
});
