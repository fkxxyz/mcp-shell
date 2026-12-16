import type { SupervisedProcess } from "../host/process-supervisor.js";
import { keyToBytes, KEY_NAMES } from "./keys.js";
import {
  compilePrompt,
  DEFAULT_PROMPT,
  matchFloor,
  systemClock,
  tailMatchesPrompt,
  waitForPrompt,
  type MatchAnchor,
  type WaitClock,
  type WaitOutcome,
  type WaitSource,
} from "./prompt-wait.js";
import type { PtyProcess } from "./pty.js";
import { diagnoseTimeout, type TimeoutDiagnosis } from "./timeout-diagnosis.js";
import { Transcript } from "./transcript.js";

/** The tty line discipline truncates canonical-mode lines at 4,096 bytes; stay below it. */
export const MAX_INPUT_BYTES = 4_000;
export const DEFAULT_QUIET_MS = 50;
export const DEFAULT_TIMEOUT_SECONDS = 10;

export type TerminalErrorCode =
  | "terminal_not_found"
  | "terminal_busy"
  | "terminal_exited"
  | "terminal_limit"
  | "invalid_argument";

export class TerminalError extends Error {
  constructor(readonly code: TerminalErrorCode, message: string) {
    super(`${code}: ${message}`);
  }
}

export type EndReason = "process_exit" | "idle_timeout" | "closed";

/** Wait options shared by `terminal_start` and `terminal_send`. */
export type WaitParams = {
  prompt?: string;
  quiet_ms?: number;
  timeout?: number;
  signal?: AbortSignal;
};

export type SendParams = WaitParams & {
  input?: string;
  keys?: string[];
  secret?: boolean;
};

export type SendResult = {
  text: string;
  status: "ready" | "timeout" | "exited";
  carriedOver: boolean;
  /** Why the wait ended without a prompt; present on a timeout that actually waited (not on a zero-second poll). */
  diagnosis?: TimeoutDiagnosis;
};

export type TerminalInfo = {
  terminal_id: string;
  command: string;
  status: "running" | "exited";
  exit_code: number | null;
  end_reason: EndReason | null;
  pid: number;
  started_at: string;
  last_activity_at: string;
  idle_deadline: string | null;
  unread_bytes: number;
};

const PASSWORD_PROMPT = /(?:password|passphrase|passcode|\bpin\b)[^\n]*:\s*$/i;

export class Terminal implements WaitSource {
  readonly transcript = new Transcript();
  readonly startedAt: number;
  readonly process: SupervisedProcess;
  lastOutputAt: number;
  lastActivityAt: number;
  exitedAt: number | undefined;
  exitCode: number | undefined;
  exitSignal: NodeJS.Signals | null = null;
  endReason: EndReason | undefined;

  private busy = false;
  private ending = false;
  /** Consecutive timeouts that actually waited, and the time they took; any other outcome resets them. */
  private timeoutStreak = 0;
  private timeoutWaitedMs = 0;
  private readonly listeners = new Set<() => void>();
  private readonly exitedPromise: Promise<void>;

  constructor(
    readonly id: string,
    readonly shellId: number,
    readonly command: string,
    private readonly pty: PtyProcess,
    private readonly defaults: { prompt?: string; quietMs?: number },
    private readonly idleTimeoutMs: number,
    private readonly clock: WaitClock = systemClock,
  ) {
    this.startedAt = this.lastOutputAt = this.lastActivityAt = clock.now();

    let markExited!: () => void;
    this.exitedPromise = new Promise<void>((resolve) => {
      markExited = resolve;
    });
    pty.onData((chunk) => {
      this.transcript.append(chunk);
      this.lastOutputAt = this.clock.now();
      this.notify();
    });
    pty.onExit(({ exitCode, signal }) => {
      this.transcript.finish();
      this.exitedAt = this.clock.now();
      this.exitCode = exitCode;
      this.exitSignal = signal;
      this.endReason ??= "process_exit";
      markExited();
      this.notify();
    });

    this.process = {
      get pid() {
        return pty.pid;
      },
      processGroup: true,
      gracefulSignal: "SIGHUP",
      isRunning: () => this.exitedAt === undefined,
      signal: (signal) => {
        try {
          pty.kill(signal);
        } catch {
          // The process may already have exited.
        }
      },
      exited: this.exitedPromise,
    };
  }

  get exited(): boolean {
    return this.exitedAt !== undefined;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /** True once the process is stopping or gone: input is no longer accepted. */
  get isEnding(): boolean {
    return this.ending || this.exited;
  }

  get idleDeadline(): number {
    return this.lastActivityAt + this.idleTimeoutMs;
  }

  isIdleExpired(now: number): boolean {
    return !this.isEnding && !this.busy && now >= this.idleDeadline;
  }

  /** Records why the process is being stopped; the first reason wins. */
  markEnding(reason: "idle_timeout" | "closed"): void {
    this.ending = true;
    this.endReason ??= reason;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Whether the transcript tail looks like a password prompt, so the next input is secret. */
  awaitingSecret(): boolean {
    return PASSWORD_PROMPT.test(this.transcript.slice(this.transcript.end - 300));
  }

  info(): TerminalInfo {
    const unread = this.transcript.slice(this.transcript.cursor);
    return {
      terminal_id: this.id,
      command: this.command,
      status: this.exited ? "exited" : "running",
      exit_code: this.exitSignal ? null : (this.exitCode ?? null),
      end_reason: this.endReason ?? null,
      pid: this.pty.pid,
      started_at: new Date(this.startedAt).toISOString(),
      last_activity_at: new Date(this.lastActivityAt).toISOString(),
      idle_deadline: this.exited ? null : new Date(this.idleDeadline).toISOString(),
      unread_bytes: Buffer.byteLength(unread),
    };
  }

  /**
   * Writes the optional input and keys, then waits for the terminal to become ready, exit, or time out.
   * Arguments are validated as a whole before the first byte is written.
   */
  async send(params: SendParams): Promise<SendResult> {
    const wait = this.resolveWait(params);
    const { input, keys = [] } = params;
    const written = this.encode(input, keys);
    if (this.busy) {
      throw new TerminalError("terminal_busy", `Terminal ${this.id} is waiting on another terminal_send; wait for it to return.`);
    }
    if (written !== undefined && this.isEnding) {
      throw new TerminalError("terminal_exited", `Terminal ${this.id} has exited; input cannot be sent. Read the remaining output or close it.`);
    }

    this.busy = true;
    const callStart = (this.lastActivityAt = this.clock.now());
    try {
      const sendStart = this.transcript.end;
      const carriedOver = this.transcript.cursor < sendStart;
      if (written !== undefined) this.pty.write(written);

      // The last non-empty line: a trailing line break in the input must not hide the echo.
      const echo = input === undefined || params.secret ? undefined : input.split("\n").filter(Boolean).at(-1);
      const anchor: MatchAnchor = { sendStart, sent: written !== undefined, echo };
      const outcome = await waitForPrompt(this, anchor, { ...wait, signal: params.signal }, this.clock);
      if (outcome === "aborted") throw new Error("Request aborted");

      // Before `consume()`: the diagnosis reads the transcript from the delivery cursor.
      const diagnosis = this.diagnose(outcome, wait, anchor, callStart);
      return { text: this.transcript.consume(), status: outcome, carriedOver, ...(diagnosis ? { diagnosis } : {}) };
    } finally {
      this.busy = false;
      this.lastActivityAt = this.clock.now();
    }
  }

  /** Returns and consumes whatever output remains without waiting. */
  drain(): string {
    return this.transcript.consume();
  }

  /** Updates the timeout streak and explains a timeout; undefined for every other outcome and for polls. */
  private diagnose(
    outcome: WaitOutcome,
    wait: ResolvedWait,
    anchor: MatchAnchor,
    callStart: number,
  ): TimeoutDiagnosis | undefined {
    if (outcome !== "timeout") {
      this.timeoutStreak = 0;
      this.timeoutWaitedMs = 0;
      return undefined;
    }
    // A zero-second wait is the caller reading what is there, not a wait that failed: it neither counts nor resets.
    if (wait.timeoutMs <= 0) return undefined;

    const now = this.clock.now();
    const waitedMs = now - callStart;
    this.timeoutStreak += 1;
    this.timeoutWaitedMs += waitedMs;
    return diagnoseTimeout({
      waitedMs,
      timeoutMs: wait.timeoutMs,
      output: this.transcript.slice(matchFloor(this.transcript, anchor) ?? anchor.sendStart),
      silentMs: now - this.lastOutputAt,
      defaultMatches: wait.custom && tailMatchesPrompt(this.transcript, anchor, DEFAULT_PROMPT_PATTERN),
      prompt: { source: wait.promptSource, custom: wait.custom },
      streak: this.timeoutStreak,
      totalWaitedMs: this.timeoutWaitedMs,
    });
  }

  private resolveWait(params: WaitParams): ResolvedWait {
    // An empty prompt means "not given": models routinely fill optional string parameters with "", and an
    // empty expression would match any output, reporting ready in the middle of a line.
    const given = params.prompt || this.defaults.prompt;
    const source = given || DEFAULT_PROMPT;
    return {
      promptSource: source,
      custom: Boolean(given),
      prompt: compileValidPrompt(source),
      quietMs: params.quiet_ms ?? this.defaults.quietMs ?? DEFAULT_QUIET_MS,
      timeoutMs: (params.timeout ?? DEFAULT_TIMEOUT_SECONDS) * 1_000,
    };
  }

  /** Builds the single write for `input` (plus Enter) and `keys`; undefined when nothing is sent. */
  private encode(input: string | undefined, keys: string[]): string | undefined {
    let data = "";
    if (input !== undefined) {
      const bytes = Buffer.byteLength(input);
      if (bytes > MAX_INPUT_BYTES) {
        throw new TerminalError(
          "invalid_argument",
          `input is ${bytes} bytes; the limit is ${MAX_INPUT_BYTES}. Write larger content to a file and load it with the program's own command.`,
        );
      }
      data += `${input}\r`;
    }
    for (const key of keys) {
      const bytes = keyToBytes(key);
      if (bytes === undefined) {
        throw new TerminalError(
          "invalid_argument",
          `unknown key ${JSON.stringify(key)}; use ${KEY_NAMES.join(", ")} or exactly one literal character.`,
        );
      }
      data += bytes;
    }
    return input === undefined && keys.length === 0 ? undefined : data;
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

type ResolvedWait = {
  prompt: RegExp;
  promptSource: string;
  /** The caller supplied the prompt, at start or for this call, instead of the default rule. */
  custom: boolean;
  quietMs: number;
  timeoutMs: number;
};

const DEFAULT_PROMPT_PATTERN = compilePrompt(DEFAULT_PROMPT);

export function compileValidPrompt(source: string): RegExp {
  try {
    return compilePrompt(source);
  } catch (error) {
    throw new TerminalError("invalid_argument", `prompt is not a valid regular expression: ${(error as Error).message}`);
  }
}
