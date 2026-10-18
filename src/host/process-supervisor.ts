import { spawn, type ChildProcess } from "node:child_process";

/** The minimal process shape the supervisor can terminate: a child process or a PTY terminal. */
export type SupervisedProcess = {
  readonly pid: number | undefined;
  /** Whether the process leads its own process group, so signals address its descendants too. */
  readonly processGroup: boolean;
  /** First signal of the termination ladder. Defaults to SIGTERM. */
  readonly gracefulSignal?: NodeJS.Signals;
  isRunning(): boolean;
  /** Signals only the process itself; used when its group cannot be signalled. */
  signal(signal: NodeJS.Signals): void;
  /** Settles once the process has exited; never rejects. */
  readonly exited: Promise<void>;
};

const SHUTDOWN_GRACE_MS = 1_000;

export class ProcessSupervisor {
  private readonly tracked = new Map<ChildProcess | SupervisedProcess, SupervisedProcess>();
  private closePromise: Promise<void> | undefined;

  track(target: ChildProcess | SupervisedProcess, options: { processGroup?: boolean } = {}): () => void {
    const entry = adapt(target, options.processGroup ?? false);

    if (this.closePromise) {
      signalProcess(entry, "SIGKILL");
      throw new Error("Process supervisor is closing");
    }

    this.tracked.set(target, entry);
    const cleanup = () => {
      if (this.tracked.get(target) === entry) this.tracked.delete(target);
    };
    void entry.exited.then(cleanup);
    return cleanup;
  }

  terminate(target: ChildProcess | SupervisedProcess): void {
    signalProcess(this.tracked.get(target) ?? adapt(target, false), "SIGKILL");
  }

  /** Sends the graceful signal, waits up to `graceMs` for exit, then SIGKILLs the process group and waits again. */
  async stop(target: ChildProcess | SupervisedProcess, graceMs: number): Promise<void> {
    const entry = this.tracked.get(target) ?? adapt(target, false);
    signalProcess(entry, entry.gracefulSignal ?? "SIGTERM");
    await waitUntilStopped(entry, graceMs);
    if (!isEntryRunning(entry)) return;
    signalProcess(entry, "SIGKILL");
    await waitUntilStopped(entry, graceMs);
  }

  close(): Promise<void> {
    this.closePromise ??= this.stopTracked();
    return this.closePromise;
  }

  private async stopTracked(): Promise<void> {
    await Promise.all([...this.tracked.keys()].map((target) => this.stop(target, SHUTDOWN_GRACE_MS)));
    this.tracked.clear();
  }
}

function isSupervised(target: ChildProcess | SupervisedProcess): target is SupervisedProcess {
  return "exited" in target;
}

function adapt(target: ChildProcess | SupervisedProcess, processGroup: boolean): SupervisedProcess {
  if (isSupervised(target)) return target;
  const child = target;
  return {
    get pid() {
      return child.pid;
    },
    processGroup,
    isRunning: () => child.pid !== undefined && child.exitCode === null && child.signalCode === null,
    signal(signal) {
      try {
        child.kill(signal);
      } catch {
        // The process may already have exited.
      }
    },
    exited: waitForChild(child),
  };
}

function signalProcess(entry: SupervisedProcess, signal: NodeJS.Signals): void {
  const pid = entry.pid;
  if (!pid) {
    entry.signal(signal);
    return;
  }

  if (entry.processGroup && process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // Fall through to signalling the direct process.
    }
  }

  if (entry.processGroup && process.platform === "win32" && signal === "SIGKILL") {
    try {
      spawn("taskkill", ["/F", "/T", "/PID", String(pid)], {
        stdio: "ignore",
        windowsHide: true,
        detached: true,
      }).unref();
      return;
    } catch {
      // Fall through to signalling the direct process.
    }
  }

  entry.signal(signal);
}

function isEntryRunning(entry: SupervisedProcess): boolean {
  if (entry.processGroup && process.platform !== "win32" && entry.pid !== undefined) {
    return processGroupExists(entry.pid);
  }
  return entry.isRunning();
}

function processGroupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error: any) {
    return error?.code !== "ESRCH";
  }
}

async function waitUntilStopped(entry: SupervisedProcess, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (isEntryRunning(entry) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function waitForChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) {
    return Promise.resolve();
  }

  return new Promise((resolveWait) => {
    const done = () => {
      child.off("close", done);
      child.off("error", done);
      resolveWait();
    };
    child.once("close", done);
    child.once("error", done);
  });
}
