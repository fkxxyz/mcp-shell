import assert from "node:assert/strict";
import test from "node:test";
import { ProcessSupervisor } from "../src/host/process-supervisor.js";
import type { PtyBackend, PtyExit, PtyProcess, PtySpawnOptions } from "../src/terminal/pty.js";
import { TerminalManager, type TerminalManagerOptions } from "../src/terminal/terminal-manager.js";
import { TerminalError } from "../src/terminal/terminal.js";

let nextPid = 2_000_000_000; // above pid_max, so supervisor group signals can never hit a real process

class FakePty implements PtyProcess {
  readonly pid = nextPid++;
  readonly writes: string[] = [];
  readonly kills: NodeJS.Signals[] = [];
  /** Signals on which the fake process exits, like bash exiting on SIGHUP. */
  exitOn: NodeJS.Signals[] = ["SIGHUP", "SIGKILL"];
  private dataCallback: (data: Buffer) => void = () => {};
  private exitCallback: (exit: PtyExit) => void = () => {};

  constructor(readonly options: PtySpawnOptions) {}

  onData(callback: (data: Buffer) => void) {
    this.dataCallback = callback;
  }
  onExit(callback: (exit: PtyExit) => void) {
    this.exitCallback = callback;
  }
  write(data: string | Buffer) {
    this.writes.push(data.toString());
  }
  kill(signal: NodeJS.Signals) {
    this.kills.push(signal);
    if (this.exitOn.includes(signal)) this.exit(0, signal);
  }
  emit(text: string) {
    this.dataCallback(Buffer.from(text));
  }
  exit(exitCode = 0, signal: NodeJS.Signals | null = null) {
    this.exitCallback({ exitCode, signal });
  }
}

class TestClock {
  time = 1_000_000;
  now() {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number) {
    return setTimeout(callback, ms);
  }
  clearTimeout(handle: unknown) {
    clearTimeout(handle as NodeJS.Timeout);
  }
}

function setup(overrides: Partial<TerminalManagerOptions> = {}) {
  const ptys: FakePty[] = [];
  const backend: PtyBackend = {
    spawn(options) {
      const pty = new FakePty(options);
      ptys.push(pty);
      return pty;
    },
  };
  const clock = new TestClock();
  const processes = new ProcessSupervisor();
  const manager = new TerminalManager({
    backend,
    processes,
    commandPath: { userBinDir: "/user-bin", repoBinDir: "/repo-bin" },
    maxCount: 8,
    idleTimeoutSeconds: 1_800,
    clock,
    ...overrides,
  });
  return { manager, ptys, clock, processes };
}

const READY = { quiet_ms: 0, timeout: 1 };

async function startShell(manager: TerminalManager, ptys: FakePty[], shellId = 1, command = "gdb", banner = "banner\n(gdb) ") {
  const starting = manager.start(shellId, "/work", { command, ...READY });
  ptys.at(-1)!.emit(banner);
  return starting;
}

test("start spawns bash -c in the Shell root with the terminal environment and returns the first prompt", async () => {
  const { manager, ptys } = setup();
  const { terminal, result } = await startShell(manager, ptys);

  assert.match(terminal.id, /^t_[a-z0-9]{6}$/);
  assert.deepEqual(result, { text: "banner\n(gdb) ", status: "ready", carriedOver: false });
  const { options } = ptys[0];
  assert.equal(options.file, "/bin/bash");
  assert.deepEqual(options.args, ["-c", "gdb"]);
  assert.equal(options.cwd, "/work");
  assert.equal(options.cols, 200);
  assert.equal(options.rows, 10_000);
  assert.equal(options.env.TERM, "dumb");
  assert.equal(options.env.PAGER, "cat");
  assert.match(options.env.PATH ?? "", /^\/user-bin:\/repo-bin(:|$)/);
  await manager.closeTerminal(1, terminal.id);
});

test("send writes input with Enter and keys as one write, excludes the echo, and consumes output", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  const sending = manager.send(1, terminal.id, { input: "print 1", keys: ["C-c", "y"], ...READY });
  assert.deepEqual(ptys[0].writes, ["print 1\r\x03y"]);
  ptys[0].emit("print 1\r\n$1 = 1\r\n(gdb) ");
  const { result } = await sending;
  assert.deepEqual(result, { text: "print 1\n$1 = 1\n(gdb) ", status: "ready", carriedOver: false });

  const again = await manager.send(1, terminal.id, { timeout: 0 });
  assert.equal(again.result.text, "");
  await manager.closeTerminal(1, terminal.id);
});

test("input absent writes nothing; empty input presses Enter; keys alone send no Enter", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  await manager.send(1, terminal.id, { timeout: 0 });
  assert.deepEqual(ptys[0].writes, []);
  const enter = manager.send(1, terminal.id, { input: "", ...READY });
  ptys[0].emit("\n(gdb) ");
  await enter;
  const keys = manager.send(1, terminal.id, { keys: ["Tab"], ...READY });
  ptys[0].emit("complete\n(gdb) ");
  await keys;
  assert.deepEqual(ptys[0].writes, ["\r", "\t"]);
  await manager.closeTerminal(1, terminal.id);
});

test("late output after a timeout is delivered by the next call as carried_over", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  const slow = await manager.send(1, terminal.id, { input: "run", quiet_ms: 0, timeout: 0.05 });
  assert.equal(slow.result.status, "timeout");
  ptys[0].emit("done\n(gdb) ");
  const next = await manager.send(1, terminal.id, READY);
  assert.deepEqual(next.result, { text: "done\n(gdb) ", status: "ready", carriedOver: true });
  await manager.closeTerminal(1, terminal.id);
});

test("invalid arguments are rejected before anything is written", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);
  const code = async (params: Parameters<TerminalManager["send"]>[2]) => {
    const error = await manager.send(1, terminal.id, params).catch((caught) => caught);
    assert.ok(error instanceof TerminalError);
    return error.code;
  };

  assert.equal(await code({ input: "x".repeat(4_001) }), "invalid_argument");
  assert.equal(await code({ input: "é".repeat(2_001) }), "invalid_argument");
  assert.equal(await code({ input: "ok", keys: ["Enter", "NoSuchKey"] }), "invalid_argument");
  assert.equal(await code({ input: "ok", prompt: "(" }), "invalid_argument");
  assert.deepEqual(ptys[0].writes, []);

  const exactly = manager.send(1, terminal.id, { input: "x".repeat(4_000), ...READY });
  assert.equal(ptys[0].writes.length, 1);
  ptys[0].emit("\n(gdb) ");
  await exactly;
  await manager.closeTerminal(1, terminal.id);
});

test("start validates prompt and idle_timeout before spawning", async () => {
  const { manager, ptys } = setup();
  for (const params of [{ prompt: "(" }, { idle_timeout: 0 }, { idle_timeout: -5 }, { idle_timeout: 86_401 }, { idle_timeout: Number.NaN }]) {
    const error = await manager.start(1, "/work", { command: "x", ...params }).catch((caught) => caught);
    assert.ok(error instanceof TerminalError && error.code === "invalid_argument", JSON.stringify(params));
  }
  assert.equal(ptys.length, 0);

  const allowed = setup({ idleTimeoutSeconds: 100_000 });
  const starting = allowed.manager.start(1, "/work", { command: "x", idle_timeout: 100_000, ...READY });
  allowed.ptys[0].emit("$ ");
  const { terminal } = await starting;
  assert.equal(terminal.idleDeadline - terminal.lastActivityAt, 100_000_000);
  await allowed.manager.closeTerminal(1, terminal.id);
});

test("a second send while one is waiting fails with terminal_busy and writes nothing", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  const first = manager.send(1, terminal.id, { input: "long", quiet_ms: 0, timeout: 1 });
  const second = await manager.send(1, terminal.id, { input: "other" }).catch((caught) => caught);
  assert.ok(second instanceof TerminalError && second.code === "terminal_busy");
  assert.deepEqual(ptys[0].writes, ["long\r"]);

  ptys[0].emit("long\n(gdb) ");
  await first;
  await manager.send(1, terminal.id, { timeout: 0 });
  await manager.closeTerminal(1, terminal.id);
});

test("a terminal that exits stays readable, rejects input, and reports its exit", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  const waiting = manager.send(1, terminal.id, { input: "quit", ...READY });
  ptys[0].emit("quit\nbye\n");
  ptys[0].exit(3);
  const { result } = await waiting;
  assert.equal(result.status, "exited");
  assert.equal(result.text, "quit\nbye\n");
  assert.equal(terminal.exitCode, 3);
  assert.equal(terminal.endReason, "process_exit");

  const input = await manager.send(1, terminal.id, { input: "more" }).catch((caught) => caught);
  assert.ok(input instanceof TerminalError && input.code === "terminal_exited");
  const keys = await manager.send(1, terminal.id, { keys: ["C-c"] }).catch((caught) => caught);
  assert.ok(keys instanceof TerminalError && keys.code === "terminal_exited");
  assert.deepEqual(ptys[0].writes, ["quit\r"]);

  const read = await manager.send(1, terminal.id, { timeout: 0 });
  assert.equal(read.result.status, "exited");
  const [info] = manager.list(1);
  assert.equal(info.status, "exited");
  assert.equal(info.exit_code, 3);
  assert.equal(info.end_reason, "process_exit");
  assert.equal(info.idle_deadline, null);
});

test("a terminal killed by a signal reports the signal instead of an exit code", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);
  ptys[0].exit(0, "SIGSEGV");
  assert.equal(terminal.exitSignal, "SIGSEGV");
  assert.equal(manager.list(1)[0].exit_code, null);
  await manager.closeTerminal(1, terminal.id);
});

test("terminals are owned by their Shell", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys, 1);
  await startShell(manager, ptys, 2, "python3", ">>> ");

  const error = await manager.send(2, terminal.id, { timeout: 0 }).catch((caught) => caught);
  assert.ok(error instanceof TerminalError && error.code === "terminal_not_found");
  assert.match(error.message, /restart/);
  const close = await manager.closeTerminal(2, terminal.id).catch((caught) => caught);
  assert.ok(close instanceof TerminalError && close.code === "terminal_not_found");
  assert.deepEqual(manager.list(1).map((item) => item.terminal_id), [terminal.id]);
  assert.equal(manager.list(2).length, 1);
  assert.equal(manager.list(3).length, 0);
});

test("idle terminals are hung up and kept as exited records until retention ends", async () => {
  const { manager, ptys, clock } = setup({ retentionMs: 300_000 });
  const { terminal } = await startShell(manager, ptys);
  ptys[0].emit("noise\n");
  assert.equal(terminal.idleDeadline, terminal.lastActivityAt + 1_800_000);

  clock.time += 1_799_000;
  manager.sweep();
  assert.deepEqual(ptys[0].kills, [], "output is not activity but the deadline has not passed yet");

  clock.time += 1_000;
  manager.sweep();
  await terminal.process.exited;
  assert.deepEqual(ptys[0].kills, ["SIGHUP"]);
  assert.equal(terminal.endReason, "idle_timeout");

  const read = await manager.send(1, terminal.id, { timeout: 0 });
  assert.equal(read.result.status, "exited");
  assert.equal(read.result.text, "noise\n");

  clock.time += 299_000;
  manager.sweep();
  assert.equal(manager.list(1).length, 1);
  clock.time += 1_000;
  manager.sweep();
  assert.equal(manager.list(1).length, 0);
  const gone = await manager.send(1, terminal.id, { timeout: 0 }).catch((caught) => caught);
  assert.ok(gone instanceof TerminalError && gone.code === "terminal_not_found");
});

test("a terminal with a wait in progress is never idle, and sends restart the idle clock", async () => {
  const { manager, ptys, clock } = setup();
  const { terminal } = await startShell(manager, ptys);

  clock.time += 1_000_000;
  const waiting = manager.send(1, terminal.id, { input: "run", quiet_ms: 0, timeout: 5 });
  clock.time += 2_000_000;
  manager.sweep();
  assert.deepEqual(ptys[0].kills, []);

  ptys[0].emit("run\n(gdb) ");
  await waiting;
  assert.equal(terminal.lastActivityAt, clock.time);
  manager.sweep();
  assert.deepEqual(ptys[0].kills, []);
  await manager.closeTerminal(1, terminal.id);
});

test("the count limit evicts the oldest exited record or fails with terminal_limit", async () => {
  const { manager, ptys, clock } = setup({ maxCount: 2 });
  const first = (await startShell(manager, ptys)).terminal;
  const second = (await startShell(manager, ptys)).terminal;

  const full = await manager.start(1, "/work", { command: "third", ...READY }).catch((caught) => caught);
  assert.ok(full instanceof TerminalError && full.code === "terminal_limit");
  assert.equal(ptys.length, 2);

  ptys[1].exit(0);
  clock.time += 10;
  ptys[0].exit(0);
  const third = startShell(manager, ptys, 1, "third");
  const { terminal } = await third;
  assert.deepEqual(
    manager.list(1).map((item) => item.terminal_id).sort(),
    [first.id, terminal.id].sort(),
    "the oldest exited record (the second terminal) was evicted",
  );
  assert.ok(!manager.list(1).some((item) => item.terminal_id === second.id));
});

test("close hangs up the process, returns the remaining output, removes the record, and ends a waiting send", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);

  const waiting = manager.send(1, terminal.id, { input: "run", quiet_ms: 0, timeout: 5 });
  ptys[0].emit("run\nlast words\n");
  const closed = await manager.closeTerminal(1, terminal.id);
  assert.deepEqual(ptys[0].kills, ["SIGHUP"]);
  assert.equal(closed.status, "exited");
  assert.equal(terminal.endReason, "closed");
  const sent = await waiting;
  assert.equal(sent.result.status, "exited");
  assert.equal(closed.text + sent.result.text, "run\nlast words\n", "the output goes to exactly one of the two callers");
  assert.equal(manager.list(1).length, 0);
  const gone = await manager.closeTerminal(1, terminal.id).catch((caught) => caught);
  assert.ok(gone instanceof TerminalError && gone.code === "terminal_not_found");
});

test("close of an exited terminal returns its unread output without signalling", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys);
  ptys[0].emit("tail\n");
  ptys[0].exit(0);
  const closed = await manager.closeTerminal(1, terminal.id);
  assert.equal(closed.text, "tail\n");
  assert.deepEqual(ptys[0].kills, []);
  assert.equal(terminal.endReason, "process_exit");
});

test("a closing manager refuses new terminals and the supervisor hangs up running ones", async () => {
  const { manager, ptys, processes } = setup();
  await startShell(manager, ptys);

  manager.close();
  const refused = await manager.start(1, "/work", { command: "x", ...READY }).catch((caught) => caught);
  assert.match(String(refused), /shutting down/);
  await processes.close();
  assert.deepEqual(ptys[0].kills, ["SIGHUP"]);
  assert.equal(ptys.length, 1);
});

test("an unavailable manager reports itself so tools are not registered", async () => {
  const { manager } = setup({ backend: undefined });
  assert.equal(manager.available, false);
  await assert.rejects(manager.start(1, "/work", { command: "x" }), /unavailable/);
});

test("password-like prompts at the transcript tail are detected", async () => {
  const { manager, ptys } = setup();
  const { terminal } = await startShell(manager, ptys, 1, "ssh host", "banner\n");
  const cases: Array<[string, boolean]> = [
    ["user@host's Password: ", true],
    ["[sudo] password for me: ", true],
    ["Enter passphrase for key '/home/me/.ssh/id_ed25519': ", true],
    ["Enter PIN: ", true],
    ["Passcode:", true],
    ["Password: done\n$ ", false],
    ["$ ", false],
  ];
  for (const [tail, expected] of cases) {
    ptys[0].emit(`\n${tail}`);
    assert.equal(terminal.awaitingSecret(), expected, tail);
  }
  await manager.closeTerminal(1, terminal.id);
});
