// Explains a wait that ended without a prompt. Pure: the terminal gathers the facts, this file only
// classifies them, so every branch can be tested with plain values. Wording for the model lives in
// `src/tools/terminal.ts`; this file decides what happened, not how to say it.

/** Output that has been quiet at least this long counts as stopped (shorter waits use half of them). */
export const STOPPED_AFTER_MS = 1_000;

/** Longest tail of the output kept in a diagnosis, so `details` stays small. */
const MAX_LAST_LINE = 500;

export type TimeoutKind =
  /** The default rule would have matched, but the caller's prompt did not: the prompt is probably wrong. */
  | "prompt_mismatch"
  /** The program produced nothing, so no prompt could have matched. */
  | "no_output"
  /** Output was still arriving when the wait ended: the program is busy. */
  | "still_output"
  /** Output stopped on something that matches no prompt: working silently, or waiting with another prompt. */
  | "stalled";

export type TimeoutFacts = {
  /** How long this call actually waited. */
  waitedMs: number;
  /** The wait limit of this call; positive, because a zero wait is a poll and is not diagnosed. */
  timeoutMs: number;
  /** What the program printed during this call, after the echo of the input. */
  output: string;
  /** Time since the last output chunk. */
  silentMs: number;
  /** Whether the default prompt rule matches the current tail; only asked when the caller supplied a prompt. */
  defaultMatches: boolean;
  prompt: { source: string; custom: boolean };
  /** Consecutive timeouts of this terminal, this one included. */
  streak: number;
  /** Total time spent in those consecutive timeouts, this one included. */
  totalWaitedMs: number;
};

export type TimeoutDiagnosis = {
  kind: TimeoutKind;
  waitedMs: number;
  silentMs: number;
  /** The last non-empty line of the output; empty when there was none. */
  lastLine: string;
  prompt: { source: string; custom: boolean };
  streak: number;
  totalWaitedMs: number;
};

export function diagnoseTimeout(facts: TimeoutFacts): TimeoutDiagnosis {
  const lastLine = lastLineOf(facts.output);
  const stopped = facts.silentMs >= Math.min(STOPPED_AFTER_MS, facts.timeoutMs / 2);

  let kind: TimeoutKind;
  if (facts.output.trim() === "") kind = "no_output";
  else if (!stopped) kind = "still_output";
  else if (facts.prompt.custom && facts.defaultMatches) kind = "prompt_mismatch";
  else kind = "stalled";

  return {
    kind,
    waitedMs: facts.waitedMs,
    silentMs: facts.silentMs,
    lastLine,
    prompt: facts.prompt,
    streak: facts.streak,
    totalWaitedMs: facts.totalWaitedMs,
  };
}

function lastLineOf(output: string): string {
  const line = output.replace(/\s+$/, "").split("\n").at(-1) ?? "";
  return line.length > MAX_LAST_LINE ? line.slice(-MAX_LAST_LINE) : line;
}
