import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ProcessSupervisor } from "../src/host/process-supervisor.js";
import { loadPtyBackend } from "../src/terminal/pty.js";
import { TerminalManager } from "../src/terminal/terminal-manager.js";
import { isProcessAlive as alive, waitUntil } from "./helpers.js";

const backend = await loadPtyBackend();
const hasPython = (() => {
  try {
    execFileSync("python3", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const skip = process.platform === "win32" || !backend ? "PTY backend unavailable" : false;

async function withManager(run: (manager: TerminalManager, cwd: string) => Promise<void>): Promise<void> {
  const cwd = await mkdtemp(join(tmpdir(), "mcp-terminal-pty-"));
  const processes = new ProcessSupervisor();
  const manager = new TerminalManager({
    backend,
    processes,
    commandPath: { userBinDir: join(cwd, "user-bin"), repoBinDir: join(cwd, "repo-bin") },
    maxCount: 8,
    idleTimeoutSeconds: 1_800,
  });
  try {
    await run(manager, cwd);
  } finally {
    manager.close();
    await processes.close();
    await rm(cwd, { recursive: true, force: true });
  }
}

const waitFor = (condition: () => boolean, timeoutMs = 3_000) =>
  waitUntil(() => (condition() ? true : undefined), timeoutMs).then(() => true, () => false);

const BASH = "PS1='T> ' exec bash --norc --noprofile -i";

test("bash: prompt, echo, environment, and working directory", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal, result } = await manager.start(1, cwd, { command: BASH });
    assert.equal(result.status, "ready");
    assert.equal(result.text, "T> ");

    const echo = await manager.send(1, terminal.id, { input: "echo hi; echo $TERM $PAGER; pwd" });
    assert.equal(echo.result.status, "ready");
    assert.equal(echo.result.text, `echo hi; echo $TERM $PAGER; pwd\nhi\ndumb cat\n${await realpath(cwd)}\nT> `);
  });
});

test("bash: output after a timeout is delivered by the next call as carried_over", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, { command: BASH });

    const slow = await manager.send(1, terminal.id, { input: "sleep 0.3; echo done", timeout: 0.1 });
    assert.equal(slow.result.status, "timeout");
    await waitFor(() => terminal.transcript.slice(terminal.transcript.cursor).endsWith("done\nT> "));

    const rest = await manager.send(1, terminal.id, { timeout: 5 });
    assert.equal(rest.result.status, "ready");
    assert.equal(rest.result.carriedOver, true);
    assert.match(rest.result.text, /done\nT> $/);
  });
});

test("bash: a concurrent send is busy, C-c interrupts, and keys type without Enter", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, { command: BASH });

    const waiting = manager.send(1, terminal.id, { input: "sleep 0.5", timeout: 5 });
    assert.equal(terminal.isBusy, true);
    await assert.rejects(manager.send(1, terminal.id, { input: "x" }), /terminal_busy/);
    assert.equal((await waiting).result.status, "ready");

    const hung = await manager.send(1, terminal.id, { input: "sleep 30", timeout: 0.2 });
    assert.equal(hung.result.status, "timeout");
    const cancelled = await manager.send(1, terminal.id, { keys: ["C-c"] });
    assert.equal(cancelled.result.status, "ready");
    assert.match(cancelled.result.text, /\^C\nT> $/);

    const typed = await manager.send(1, terminal.id, { keys: ["e", "c", "h", "o", "Space", "k", "Enter"] });
    assert.match(typed.result.text, /k\nT> $/);
  });
});

test("bash: exit reports the exit code and rejects further input", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, { command: BASH });
    const exit = await manager.send(1, terminal.id, { input: "exit 7" });
    assert.equal(exit.result.status, "exited");
    assert.equal(terminal.exitCode, 7);
    assert.equal(terminal.endReason, "process_exit");
    await assert.rejects(manager.send(1, terminal.id, { input: "x" }), /terminal_exited/);
  });
});

test("bash: input of exactly 4,000 bytes passes through the tty line limit", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, { command: "cat", timeout: 0.1 });
    const line = "x".repeat(4_000);
    const sent = await manager.send(1, terminal.id, { input: line, timeout: 0.5 });
    assert.equal(sent.result.text.split(line).length - 1, 2, "echo and cat output both carry the full line");
    await assert.rejects(manager.send(1, terminal.id, { input: "x".repeat(4_001) }), /invalid_argument/);
    await manager.closeTerminal(1, terminal.id);
  });
});

test("bash: a hidden password prompt is recognized by the default rule", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal, result } = await manager.start(1, cwd, {
      command: "read -s -p 'Password: ' secret; echo; echo got-$secret",
    });
    assert.equal(result.text, "Password: ");
    assert.equal(terminal.awaitingSecret(), true);
    const answer = await manager.send(1, terminal.id, { input: "hunter2", secret: true });
    assert.match(answer.result.text, /got-hunter2/);
    assert.equal(answer.result.status, "exited");
  });
});

test("close hangs up the shell and its background jobs", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, { command: BASH });
    const started = await manager.send(1, terminal.id, { input: "sleep 300 & echo job=$!" });
    const job = Number(/job=(\d+)/.exec(started.result.text.split("\n").at(-2)!)?.[1]);
    assert.ok(job > 0, started.result.text);
    assert.equal(alive(job), true);

    const startedAt = Date.now();
    const closed = await manager.closeTerminal(1, terminal.id);
    assert.equal(closed.terminal.endReason, "closed");
    assert.ok(Date.now() - startedAt < 1_900, "SIGHUP ends interactive bash without waiting out the 2s grace period");
    assert.equal(await waitFor(() => !alive(job)), true, "the background job received the hang-up");
    assert.equal(alive(terminal.process.pid!), false);
  });
});

test("a shell that ignores SIGHUP is killed after the grace period together with its process group", { skip }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal } = await manager.start(1, cwd, {
      command: "trap '' HUP; sleep 300 & echo job=$!; while :; do sleep 1; done",
      timeout: 0.5,
    });
    const job = Number(/job=(\d+)/.exec(terminal.transcript.slice(0))?.[1]);
    assert.ok(job > 0);

    const startedAt = Date.now();
    await manager.closeTerminal(1, terminal.id);
    assert.ok(Date.now() - startedAt >= 1_800, "the ladder waited for the graceful signal to take effect");
    assert.equal(await waitFor(() => !alive(job)), true, "SIGKILL reached the whole process group");
    assert.equal(alive(terminal.process.pid!), false);
  });
});

test("python: REPL prompts, multi-line blocks, UTF-8 output, and exit", { skip: skip || (hasPython ? false : "python3 unavailable") }, async () => {
  await withManager(async (manager, cwd) => {
    const { terminal, result } = await manager.start(1, cwd, { command: "python3 -q" });
    assert.equal(result.text, ">>> ");

    const sum = await manager.send(1, terminal.id, { input: "1+1" });
    assert.equal(sum.result.text, "1+1\n2\n>>> ");

    const block = await manager.send(1, terminal.id, { input: "for i in range(2):\n    print('你好', i)" });
    assert.equal(block.result.status, "ready");
    assert.equal(block.result.text.endsWith("... "), true, block.result.text);
    const done = await manager.send(1, terminal.id, { input: "" });
    assert.match(done.result.text, /你好 0\n你好 1\n>>> $/);

    const quit = await manager.send(1, terminal.id, { input: "exit()" });
    assert.equal(quit.result.status, "exited");
    assert.equal(terminal.exitCode, 0);
  });
});
