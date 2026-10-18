import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { ProcessSupervisor, type SupervisedProcess } from "../src/host/process-supervisor.js";

function fakeProcess(options: {
  gracefulSignal?: NodeJS.Signals;
  exitOn: NodeJS.Signals[];
}): SupervisedProcess & { signals: NodeJS.Signals[] } {
  let running = true;
  let finish!: () => void;
  const exited = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const signals: NodeJS.Signals[] = [];
  return {
    pid: undefined,
    processGroup: false,
    gracefulSignal: options.gracefulSignal,
    isRunning: () => running,
    signal(signal) {
      signals.push(signal);
      if (options.exitOn.includes(signal) && running) {
        running = false;
        finish();
      }
    },
    exited,
    signals,
  };
}

test("stop sends the process's own graceful signal and does not escalate when it exits", async () => {
  const processes = new ProcessSupervisor();
  const term = fakeProcess({ exitOn: ["SIGTERM"] });
  const hup = fakeProcess({ gracefulSignal: "SIGHUP", exitOn: ["SIGHUP"] });
  processes.track(term);
  processes.track(hup);

  await processes.stop(term, 200);
  await processes.stop(hup, 200);

  assert.deepEqual(term.signals, ["SIGTERM"]);
  assert.deepEqual(hup.signals, ["SIGHUP"]);
  await processes.close();
});

test("stop escalates to SIGKILL after the grace period", async () => {
  const processes = new ProcessSupervisor();
  const stubborn = fakeProcess({ gracefulSignal: "SIGHUP", exitOn: ["SIGKILL"] });
  processes.track(stubborn);

  const startedAt = Date.now();
  await processes.stop(stubborn, 60);

  assert.deepEqual(stubborn.signals, ["SIGHUP", "SIGKILL"]);
  assert.ok(Date.now() - startedAt >= 50);
  await processes.close();
});

test("close stops every tracked process with its own graceful signal", async () => {
  const processes = new ProcessSupervisor();
  const term = fakeProcess({ exitOn: ["SIGTERM"] });
  const hup = fakeProcess({ gracefulSignal: "SIGHUP", exitOn: ["SIGHUP"] });
  processes.track(term);
  processes.track(hup);

  await processes.close();

  assert.deepEqual(term.signals, ["SIGTERM"]);
  assert.deepEqual(hup.signals, ["SIGHUP"]);
});

test("an exited supervised process is untracked and tracking after close kills it", async () => {
  const processes = new ProcessSupervisor();
  const done = fakeProcess({ exitOn: ["SIGKILL"] });
  processes.track(done);
  processes.terminate(done);
  await done.exited;
  await processes.close();
  assert.deepEqual(done.signals, ["SIGKILL"]);

  const late = fakeProcess({ exitOn: ["SIGKILL"] });
  assert.throws(() => processes.track(late), /closing/);
  assert.deepEqual(late.signals, ["SIGKILL"]);
});

test("stop terminates a tracked ChildProcess group with SIGTERM by default", {
  skip: process.platform === "win32",
}, async () => {
  const processes = new ProcessSupervisor();
  const child = spawn("/bin/bash", ["-c", "sleep 30 & wait"], { detached: true, stdio: "ignore" });
  processes.track(child, { processGroup: true });
  const closed = new Promise<void>((resolve) => child.once("close", () => resolve()));
  await new Promise((resolve) => setTimeout(resolve, 100));

  await processes.stop(child, 1_000);
  await closed;

  assert.equal(child.signalCode, "SIGTERM");
  assert.throws(() => process.kill(-child.pid!, 0), /ESRCH/);
  await processes.close();
});

test("stop and close stay bounded when a process survives SIGKILL", async () => {
  const processes = new ProcessSupervisor();
  const immortal = fakeProcess({ gracefulSignal: "SIGHUP", exitOn: [] });
  processes.track(immortal);

  const startedAt = Date.now();
  await processes.stop(immortal, 40);

  assert.deepEqual(immortal.signals, ["SIGHUP", "SIGKILL"]);
  assert.ok(Date.now() - startedAt < 1_000);
});
