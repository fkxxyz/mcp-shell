import { constants as osConstants } from "node:os";

export type PtyExit = { exitCode: number; signal: NodeJS.Signals | null };

/** The four-member view of a pseudo-terminal child that the terminal runtime depends on. */
export type PtyProcess = {
  readonly pid: number;
  onData(callback: (data: Buffer) => void): void;
  onExit(callback: (exit: PtyExit) => void): void;
  write(data: string | Buffer): void;
  kill(signal: NodeJS.Signals): void;
};

export type PtySpawnOptions = {
  file: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  cols: number;
  rows: number;
};

export type PtyBackend = {
  spawn(options: PtySpawnOptions): PtyProcess;
};

/** Loads the PTY addon. Returns undefined, after one warning, when it is unavailable on this host. */
export async function loadPtyBackend(): Promise<PtyBackend | undefined> {
  if (process.platform === "win32") {
    console.warn("Interactive terminals are not supported on Windows; terminal tools are disabled");
    return undefined;
  }

  try {
    const pty = await import("@lydell/node-pty");
    return {
      spawn({ file, args, cwd, env, cols, rows }) {
        const child = pty.spawn(file, args, {
          name: env.TERM ?? "dumb",
          cols,
          rows,
          cwd,
          env: env as Record<string, string>,
          encoding: null,
        });
        return {
          pid: child.pid,
          onData: (callback) => {
            child.onData((data) => callback(Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8")));
          },
          onExit: (callback) => {
            child.onExit(({ exitCode, signal }) => callback({ exitCode, signal: signalName(signal) }));
          },
          write: (data) => child.write(data),
          kill: (signal) => child.kill(signal),
        };
      },
    };
  } catch (error) {
    console.warn(
      `PTY backend @lydell/node-pty is unavailable; terminal tools are disabled: ${error instanceof Error ? error.message : error}`,
    );
    return undefined;
  }
}

function signalName(signal: number | undefined): NodeJS.Signals | null {
  if (!signal) return null;
  const entry = Object.entries(osConstants.signals).find(([, value]) => value === signal);
  return (entry?.[0] as NodeJS.Signals | undefined) ?? null;
}
