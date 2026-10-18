import assert from "node:assert/strict";
import test from "node:test";
import {
  compilePrompt,
  DEFAULT_PROMPT,
  PROMPT_WINDOW,
  waitForPrompt,
  type MatchAnchor,
  type WaitClock,
  type WaitOutcome,
  type WaitSource,
} from "../src/terminal/prompt-wait.js";
import { Transcript } from "../src/terminal/transcript.js";

class FakeClock implements WaitClock {
  time = 1_000;
  private timers = new Map<number, { at: number; callback: () => void }>();
  private nextId = 1;

  now() {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number) {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + ms, callback });
    return id;
  }
  clearTimeout(handle: unknown) {
    this.timers.delete(handle as number);
  }
  advance(ms: number) {
    const target = this.time + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = Math.max(this.time, due[1].at);
      due[1].callback();
    }
    this.time = target;
  }
  get pending() {
    return this.timers.size;
  }
}

class FakeSource implements WaitSource {
  transcript = new Transcript();
  exited = false;
  lastOutputAt: number;
  private listeners = new Set<() => void>();

  constructor(private readonly clock: FakeClock) {
    this.lastOutputAt = clock.now();
  }
  output(text: string) {
    this.transcript.append(Buffer.from(text));
    this.lastOutputAt = this.clock.now();
    for (const listener of [...this.listeners]) listener();
  }
  exit() {
    this.exited = true;
    for (const listener of [...this.listeners]) listener();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  get listenerCount() {
    return this.listeners.size;
  }
}

function setup(promptSource = DEFAULT_PROMPT) {
  const clock = new FakeClock();
  const source = new FakeSource(clock);
  const prompt = compilePrompt(promptSource);
  const start = (anchor: Partial<MatchAnchor>, options: { quietMs?: number; timeoutMs?: number; signal?: AbortSignal } = {}) => {
    const full: MatchAnchor = { sendStart: source.transcript.end, sent: true, ...anchor };
    let outcome: WaitOutcome | undefined;
    void waitForPrompt(source, full, { prompt, quietMs: 50, timeoutMs: 10_000, ...options }, clock).then((value) => {
      outcome = value;
    });
    return { outcome: () => outcome };
  };
  return { clock, source, start };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("ready requires the tail to match and the stream to stay quiet for quiet_ms", async () => {
  const { clock, source, start } = setup();
  const wait = start({ sent: false });
  source.output("$ ");
  clock.advance(49);
  await flush();
  assert.equal(wait.outcome(), undefined);
  clock.advance(1);
  await flush();
  assert.equal(wait.outcome(), "ready");
  assert.equal(source.listenerCount, 0);
  assert.equal(clock.pending, 0);
});

test("new output restarts the quiet period", async () => {
  const { clock, source, start } = setup();
  const wait = start({ sent: false });
  source.output("a");
  clock.advance(40);
  source.output("b");
  clock.advance(40);
  await flush();
  assert.equal(wait.outcome(), undefined);
  clock.advance(10);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("echoed input is excluded, so the echo alone is not a prompt", async () => {
  const { clock, source, start } = setup();
  const wait = start({ echo: "echo hi" });
  source.output("echo hi");
  clock.advance(200);
  await flush();
  assert.equal(wait.outcome(), undefined, "the echo is not a prompt");
  source.output("\nhi\n$ ");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("the echo search starts at sendStart, not at the delivery cursor", async () => {
  const { clock, source, start } = setup();
  source.output("echo hi\nhi\n$ ");
  const wait = start({ echo: "echo hi" });
  clock.advance(200);
  await flush();
  assert.equal(wait.outcome(), undefined, "the stale identical command must not count as this call's echo");
  source.output("echo hi");
  clock.advance(200);
  await flush();
  assert.equal(wait.outcome(), undefined);
  source.output("\nhi\n$ ");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("an unlocatable echo falls back to sendStart and requires a line break", async () => {
  const { clock, source, start } = setup();
  const wait = start({ echo: "a very long command line" });
  source.output("\r<mangled redraw");
  clock.advance(200);
  await flush();
  assert.equal(wait.outcome(), undefined, "a partial echo without a line break is not ready");
  source.output("\nresult\n>>> ");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("empty and secret input use sendStart as the floor", async () => {
  const { clock, source, start } = setup();
  source.output("old output\n");
  const wait = start({});
  source.output("\n$ ");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("prompt-like text in the middle of output does not match", async () => {
  const { clock, source, start } = setup("[$>] ");
  const wait = start({ sent: false });
  source.output("progress> still working\n");
  clock.advance(500);
  await flush();
  assert.equal(wait.outcome(), undefined);
  source.output("done\n$ ");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("with nothing sent, leftover undelivered text satisfies the rule immediately", async () => {
  const { clock, source, start } = setup();
  source.output("late banner\n$ ");
  clock.advance(100);
  const wait = start({ sent: false });
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("timeout 0 drains without waiting and reports timeout when not ready", async () => {
  const { clock, source, start } = setup();
  source.output("partial");
  const notReady = start({ sent: false }, { timeoutMs: 0 });
  await flush();
  assert.equal(notReady.outcome(), "timeout");

  clock.advance(100);
  const ready = start({ sent: false }, { timeoutMs: 0 });
  await flush();
  assert.equal(ready.outcome(), "ready");
});

test("timeout and exit are outcomes, with exit taking effect immediately", async () => {
  const { clock, source, start } = setup();
  const slow = start({ sent: false }, { timeoutMs: 1_000 });
  source.output("working\n");
  clock.advance(999);
  await flush();
  assert.equal(slow.outcome(), undefined);
  clock.advance(1);
  await flush();
  assert.equal(slow.outcome(), "timeout");
  assert.equal(source.listenerCount, 0);

  const exiting = start({ sent: false });
  source.output("$ ");
  source.exit();
  await flush();
  assert.equal(exiting.outcome(), "exited");

  const already = start({ sent: false });
  await flush();
  assert.equal(already.outcome(), "exited");
});

test("abort settles the wait and releases its listeners", async () => {
  const { clock, source, start } = setup();
  const controller = new AbortController();
  const wait = start({ sent: false }, { signal: controller.signal });
  controller.abort();
  await flush();
  assert.equal(wait.outcome(), "aborted");
  assert.equal(source.listenerCount, 0);
  assert.equal(clock.pending, 0);
});

test("the prompt only sees the last 512 characters at or after the floor", async () => {
  const { clock, source, start } = setup("START");
  const wait = start({ sent: false });
  source.output(`START${"x".repeat(PROMPT_WINDOW)}`);
  clock.advance(100);
  await flush();
  assert.equal(wait.outcome(), undefined);
  source.output("START");
  clock.advance(50);
  await flush();
  assert.equal(wait.outcome(), "ready");
});

test("prompt compilation is end-anchored and rejects invalid expressions", () => {
  assert.ok(compilePrompt("\\(gdb\\) ").test("output\n(gdb) "));
  assert.equal(compilePrompt("\\(gdb\\) ").test("(gdb) more"), false);
  assert.throws(() => compilePrompt("("), SyntaxError);
  assert.throws(() => compilePrompt("a)|(b"), SyntaxError);
});
