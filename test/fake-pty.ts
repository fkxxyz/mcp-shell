import type { PtyBackend, PtyExit, PtyProcess, PtySpawnOptions } from "../src/terminal/pty.js";

let nextPid = 2_000_000_000; // above pid_max, so supervisor group signals can never hit a real process

export class FakePty implements PtyProcess {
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


export function createFakeBackend(): { backend: PtyBackend; ptys: FakePty[] } {
  const ptys: FakePty[] = [];
  return {
    ptys,
    backend: {
      spawn(options) {
        const pty = new FakePty(options);
        ptys.push(pty);
        return pty;
      },
    },
  };
}
