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

  track(process: ChildProcess | SupervisedProcess, options: { processGroup?: boolean } = {}): () => void {
    const entry = adapt(process, options.processGroup ?? false);

    if (this.closePromise) {
      signalProcess(entry, "SIGKILL");
      throw new Error("Process supervisor is closing");
    }

    this.tracked.set(process, entry);
    const cleanup = () => {
      if (this.tracked.get(process) === entry) this.tracked.delete(process);
    };
    void entry.exited.then(cleanup);
    return cleanup;
  }

  terminate(process: ChildProcess | SupervisedProcess): void {
    signalProcess(this.tracked.get(process) ?? adapt(process, false), "SIGKILL");
  }

  /** Sends the graceful signal, waits up to `graceMs` for exit, then SIGKILLs the process group. */
  async stop(process: ChildProcess | SupervisedProcess, graceMs: number): Promise<void> {
    const entry = this.tracked.get(process) ?? adapt(process, false);
    signalProcess(entry, entry.gracefulSignal ?? "SIGTERM");
    await waitUntilStopped(entry, graceMs);
    if (isEntryRunning(entry)) signalProcess(entry, "SIGKILL");
    await Promise.race([entry.exited, waitUntilStopped(entry, SHUTDOWN_GRACE_MS)]);
  }

  close(): Promise<void> {
    this.closePromise ??= this.stopTracked();
    return this.closePromise;
  }

  private async stopTracked(): Promise<void> {
    await Promise.all([...this.tracked.entries()].map(([process]) => this.stop(process, SHUTDOWN_GRACE_MS)));
    this.tracked.clear();
  }
}

function isSupervised(process: ChildProcess | SupervisedProcess): process is SupervisedProcess {
  return "exited" in process;
}

function adapt(process: ChildProcess | SupervisedProcess, processGroup: boolean): SupervisedProcess {
  if (isSupervised(process)) return process;
  const child = process;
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
