import type { Transcript } from "./transcript.js";

/** How many trailing characters (at or after the match floor) the prompt expression may see. */
export const PROMPT_WINDOW = 512;

/** Default prompt: the tail is a non-empty line without a trailing newline. */
export const DEFAULT_PROMPT = "[^\\n]";

export type WaitClock = {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export const systemClock: WaitClock = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

/** What a wait needs from a terminal. */
export type WaitSource = {
  readonly transcript: Transcript;
  readonly exited: boolean;
  /** Clock time of the most recent output chunk. */
  readonly lastOutputAt: number;
  /** Calls the listener after every output chunk and on exit; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
};

export type MatchAnchor = {
  /** Transcript end when the call began. */
  sendStart: number;
  /** False when the call writes nothing: leftover undelivered text may then satisfy the rule. */
  sent: boolean;
  /** Last line of a non-secret input, used to locate the echo. */
  echo?: string;
};

export type WaitOptions = {
  prompt: RegExp;
  quietMs: number;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type WaitOutcome = "ready" | "timeout" | "exited" | "aborted";

/** Compiles the caller's prompt into an end-anchored expression; throws SyntaxError when it is invalid. */
export function compilePrompt(prompt: string): RegExp {
  new RegExp(prompt); // Rejects fragments that only compile once wrapped, such as `a)|(b`.
  return new RegExp(`(?:${prompt})$`);
}

/**
 * Offset from which the program's own output counts, i.e. just after the echo of the input.
 * Undefined when the echo cannot be located and no finished line exists yet, so nothing may match.
 */
export function matchFloor(transcript: Transcript, anchor: MatchAnchor): number | undefined {
  if (!anchor.sent) return transcript.cursor;
  if (!anchor.echo) return anchor.sendStart;
  const index = transcript.indexOf(anchor.echo, anchor.sendStart);
  if (index >= 0) return index + anchor.echo.length;
  // The echo cannot be located (for example readline redrew a long line): require a finished line.
  if (!transcript.slice(anchor.sendStart).includes("\n")) return undefined;
  return anchor.sendStart;
}

/** Whether the transcript tail currently looks like a prompt, ignoring the quiet period. */
export function tailMatchesPrompt(transcript: Transcript, anchor: MatchAnchor, prompt: RegExp): boolean {
  const floor = matchFloor(transcript, anchor);
  if (floor === undefined) return false;
  return prompt.test(transcript.slice(Math.max(floor, transcript.end - PROMPT_WINDOW)));
}

/** Resolves when the terminal is ready (tail matches and output is quiet), exits, times out, or is aborted. */
export function waitForPrompt(
  source: WaitSource,
  anchor: MatchAnchor,
  options: WaitOptions,
  clock: WaitClock = systemClock,
): Promise<WaitOutcome> {
  return new Promise((resolve) => {
    let quietTimer: unknown;
    let timeoutTimer: unknown;
    let settled = false;

    const finish = (outcome: WaitOutcome) => {
      if (settled) return;
      settled = true;
      clock.clearTimeout(quietTimer);
      clock.clearTimeout(timeoutTimer);
      unsubscribe();
      options.signal?.removeEventListener("abort", onAbort);
      resolve(outcome);
    };
    const onAbort = () => finish("aborted");

    const check = () => {
      if (settled) return;
      clock.clearTimeout(quietTimer);
      if (source.exited) return finish("exited");
      if (!tailMatchesPrompt(source.transcript, anchor, options.prompt)) return;

      const remaining = options.quietMs - (clock.now() - source.lastOutputAt);
      if (remaining <= 0) return finish("ready");
      quietTimer = clock.setTimeout(check, remaining);
    };

    const unsubscribe = source.subscribe(check);
    if (options.signal?.aborted) return finish("aborted");
    options.signal?.addEventListener("abort", onAbort, { once: true });

    check();
    if (settled) return;
    if (options.timeoutMs <= 0) return finish("timeout");
    timeoutTimer = clock.setTimeout(() => finish("timeout"), options.timeoutMs);
  });
}
