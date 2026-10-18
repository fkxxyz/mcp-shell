import { randomInt } from "node:crypto";
import { applyCommandPath, type CommandPathPolicy } from "../command-path.js";
import type { ProcessSupervisor } from "../host/process-supervisor.js";
import { systemClock, type WaitClock } from "./prompt-wait.js";
import type { PtyBackend } from "./pty.js";
import {
  compileValidPrompt,
  Terminal,
  TerminalError,
  type SendParams,
  type SendResult,
  type TerminalInfo,
  type WaitParams,
} from "./terminal.js";

export const TERMINAL_COLUMNS = 200;
export const TERMINAL_ROWS = 10_000;
const MAX_IDLE_TIMEOUT_SECONDS = 86_400;
const SWEEP_INTERVAL_MS = 5_000;
const EXITED_RETENTION_MS = 5 * 60_000;
const STOP_GRACE_MS = 2_000;
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export type TerminalManagerOptions = {
  /** Undefined when the PTY addon cannot load: the manager is then unavailable and its tools are not registered. */
  backend: PtyBackend | undefined;
  processes: ProcessSupervisor;
  commandPath: CommandPathPolicy;
  /** Upper bound on running plus retained exited terminals. */
  maxCount: number;
  /** Default and, together with 24 hours, bound for `idle_timeout`, in seconds. */
  idleTimeoutSeconds: number;
  clock?: WaitClock;
  sweepIntervalMs?: number;
  retentionMs?: number;
  stopGraceMs?: number;
};

export type StartParams = WaitParams & {
  command: string;
  idle_timeout?: number;
};

export type CloseResult = SendResult & { terminal: Terminal };

export class TerminalManager {
  private readonly terminals = new Map<string, Terminal>();
  private readonly clock: WaitClock;
  private sweepTimer: NodeJS.Timeout | undefined;
  private closing = false;

  constructor(private readonly options: TerminalManagerOptions) {
    this.clock = options.clock ?? systemClock;
  }

  get available(): boolean {
    return this.options.backend !== undefined;
  }

  async start(shellId: number, cwd: string, params: StartParams): Promise<{ terminal: Terminal; result: SendResult }> {
    const backend = this.options.backend;
    if (!backend) throw new Error("Interactive terminals are unavailable on this host");
    if (this.closing) throw new Error("Server is shutting down");

    const idleTimeoutMs = this.resolveIdleTimeout(params.idle_timeout) * 1_000;
    if (params.prompt !== undefined) compileValidPrompt(params.prompt);
    this.makeRoom();

    const pty = backend.spawn({
      file: "/bin/bash",
      args: ["-c", params.command],
      cwd,
      env: { ...applyCommandPath(process.env, this.options.commandPath), TERM: "dumb", PAGER: "cat" },
      cols: TERMINAL_COLUMNS,
      rows: TERMINAL_ROWS,
    });
    const terminal = new Terminal(
      this.newId(),
      shellId,
      params.command,
      pty,
      { prompt: params.prompt, quietMs: params.quiet_ms },
      idleTimeoutMs,
      this.clock,
    );
    try {
      this.options.processes.track(terminal.process);
    } catch {
      throw new Error("Server is shutting down");
    }
    this.terminals.set(terminal.id, terminal);
    this.ensureSweep();

    try {
      const result = await terminal.send({ timeout: params.timeout, signal: params.signal });
      return { terminal, result };
    } catch (error) {
      // The caller never receives the ID, so nobody could ever address or close this terminal.
      await this.closeTerminal(shellId, terminal.id).catch(() => {});
      throw error;
    }
  }

  /** Looks up a terminal owned by the given Shell. */
  get(shellId: number, terminalId: string): Terminal {
    const terminal = this.terminals.get(terminalId);
    if (!terminal || terminal.shellId !== shellId) {
      throw new TerminalError(
        "terminal_not_found",
        `No terminal ${terminalId} in this Shell. Terminals end when the server restarts; use terminal_list to see current ones.`,
      );
    }
    return terminal;
  }

  async send(shellId: number, terminalId: string, params: SendParams): Promise<{ terminal: Terminal; result: SendResult }> {
    const terminal = this.get(shellId, terminalId);
    return { terminal, result: await terminal.send(params) };
  }

  /** Stops the terminal if it is running, returns its remaining output, and removes its record. */
  async closeTerminal(shellId: number, terminalId: string): Promise<CloseResult> {
    const terminal = this.get(shellId, terminalId);
    if (!terminal.isEnding) {
      terminal.markEnding("closed");
      await this.options.processes.stop(terminal.process, this.options.stopGraceMs ?? STOP_GRACE_MS);
    } else if (!terminal.exited) {
      await terminal.process.exited;
    }
    this.terminals.delete(terminalId);
    return { terminal, text: terminal.drain(), status: "exited", carriedOver: false };
  }

  list(shellId: number): TerminalInfo[] {
    return [...this.terminals.values()]
      .filter((terminal) => terminal.shellId === shellId)
      .map((terminal) => terminal.info());
  }

  /** Stops the sweep and refuses new terminals; the process supervisor terminates the running ones. */
  close(): void {
    this.closing = true;
    this.stopSweep();
  }

  /** Expires idle terminals and drops exited records past retention. Runs on the sweep timer. */
  sweep(): void {
    const now = this.clock.now();
    for (const [id, terminal] of this.terminals) {
      if (terminal.exitedAt !== undefined) {
        if (now - terminal.exitedAt >= (this.options.retentionMs ?? EXITED_RETENTION_MS)) this.terminals.delete(id);
      } else if (terminal.isIdleExpired(now)) {
        terminal.markEnding("idle_timeout");
        this.options.processes.stop(terminal.process, this.options.stopGraceMs ?? STOP_GRACE_MS).catch((error) => {
          console.error(`Failed to stop idle terminal ${id}:`, error);
        });
      }
    }
    if (this.terminals.size === 0) this.stopSweep();
  }

  private resolveIdleTimeout(requested: number | undefined): number {
    const limit = Math.max(this.options.idleTimeoutSeconds, MAX_IDLE_TIMEOUT_SECONDS);
    if (requested === undefined) return this.options.idleTimeoutSeconds;
    if (!Number.isFinite(requested) || requested <= 0 || requested > limit) {
      throw new TerminalError("invalid_argument", `idle_timeout must be greater than 0 and at most ${limit} seconds.`);
    }
    return requested;
  }

  /** Enforces the count limit by evicting the oldest exited record, or fails when none exists. */
  private makeRoom(): void {
    if (this.terminals.size < this.options.maxCount) return;
    const oldest = [...this.terminals.values()]
      .filter((terminal) => terminal.exited)
      .sort((a, b) => a.exitedAt! - b.exitedAt!)[0];
    if (!oldest) {
      throw new TerminalError(
        "terminal_limit",
        `${this.options.maxCount} terminals already exist. Close one with terminal_close before starting another.`,
      );
    }
    this.terminals.delete(oldest.id);
  }

  private newId(): string {
    for (;;) {
      let id = "t_";
      for (let i = 0; i < 6; i++) id += ID_ALPHABET[randomInt(ID_ALPHABET.length)];
      if (!this.terminals.has(id)) return id;
    }
  }

  private ensureSweep(): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => this.sweep(), this.options.sweepIntervalMs ?? SWEEP_INTERVAL_MS);
    this.sweepTimer.unref();
  }

  private stopSweep(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
  }
}
