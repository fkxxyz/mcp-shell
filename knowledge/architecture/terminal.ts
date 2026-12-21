import { Decision, Rejected, Scenario } from "../_meta.ts";
import { continue_program, exchange } from "../requirements/terminals.ts";
import { connection, execution, observability, workspace } from "./map.ts";

export const pty = new Decision({
  summary: "Use a process-local POSIX pseudo-terminal for interactive programs, beside one-shot bash and under the same host authority.",
  because: [exchange, continue_program],
  options: [
    new Rejected("Pipes", "Programs that require a tty may buffer output, withhold prompts or refuse to read."),
    new Rejected("tmux or a screen emulator", "The contract needs a byte stream, not screen snapshots, external session persistence or full-screen interaction."),
    new Rejected("Build a native addon from source or own a Python helper", "A pinned optional prebuilt addon avoids a compiler toolchain and a second framing protocol."),
    new Rejected("SIGTERM on interactive shell close", "Interactive bash ignores it; SIGHUP lets it forward the hang-up before the supervisor escalates."),
  ],
  text: [
    "Only src/terminal/pty.ts loads the backend; Windows or a missing native backend disables these four tools without disabling the server.",
    "A terminal ID is opaque and scoped to its Shell; it is neither a durable process handle nor an MCP session ID.",
    "The supervisor sends SIGHUP and escalates to the tracked process group: allow two seconds on close or idle expiry, one on orderly shutdown.",
    "Do not infer recovery after a process crash or guaranteed termination of every descendant outside the tracked group.",
    "Revisit the backend if supported hosts lose prebuilds or the product needs screen state or persistent terminals.",
  ],
  tests: [
    "test/terminal-tools.test.ts::terminal tools are not registered when the PTY backend is unavailable",
    "test/terminal-pty.test.ts::close hangs up the shell and its background jobs",
    "test/shutdown-process.test.ts::SIGTERM hangs up running terminals with their background jobs and interrupts a waiting terminal_send",
  ],
});

export const ready = new Decision({
  summary: "Treat a quiet prompt-like tail as readiness, not a promise that the command finished.",
  because: [exchange],
  options: [
    new Rejected("Require a prompt expression", "A generic nonempty unterminated line also recognizes questions; exact expressions are optional refinements."),
    new Rejected("Wait for a second confirmation window", "One end-anchored match and one quiet interval detect an eligible tail without another delay."),
    new Rejected("Disable or strip the echo", "Some programs redraw their own input; ignore the echo for matching but preserve the observed output."),
  ],
  text: [
    "With no write the match can start at the delivery cursor; with a write it starts no earlier than the send boundary.",
    "For non-secret text, start after the echo of its last nonempty line, or require a new line break if the echo cannot be located.",
    "Match at the end of the last 512 eligible characters and wait for quiet; fresh output restarts that interval.",
    "A pause on an unterminated progress line can look ready before the command completes; use a more specific prompt or a longer quiet interval when needed.",
  ],
  tests: [
    "test/terminal-prompt-wait.test.ts::ready requires the tail to match and the stream to stay quiet for quiet_ms",
    "test/terminal-prompt-wait.test.ts::echoed input is excluded, so the echo alone is not a prompt",
    "test/terminal-prompt-wait.test.ts::an unlocatable echo falls back to sendStart and requires a line break",
    "test/terminal-prompt-wait.test.ts::prompt-like text in the middle of output does not match",
    "test/terminal-prompt-wait.test.ts::with nothing sent, leftover undelivered text satisfies the rule immediately",
    "test/terminal-pty.test.ts::python: REPL prompts, multi-line blocks, UTF-8 output, and exit",
  ],
});

export const turn = new Scenario({
  summary: "Start, write, read and close a terminal using the Shell-aware tool adapter.",
  involves: [workspace, execution, observability, pty, ready], serves: [exchange],
  text: [
    "Start returns the banner and first wait result; the command runs through /bin/bash -c at the Shell root with its command path, TERM=dumb, PAGER=cat and a fixed 200×10000 tty.",
    "The MCP registration in src/tools/terminal.ts owns parameter schemas, ranges, key names and result presentation; do not maintain another parameter table.",
    "Send submits input with Enter followed by any keys in one write; input is bounded at 4000 UTF-8 bytes to stay below the tty line limit.",
    "Only one wait may own a terminal; concurrent input fails before writing and a stopping or exited terminal accepts only reads.",
    "The cleaned transcript decodes UTF-8 with replacement for malformed bytes, strips escape sequences across chunk boundaries, normalizes CRLF and drops lone carriage returns rather than rendering a screen.",
    "A 1048576-code-unit retention bound and a delivery cursor limit history; the reply keeps at most 2000 lines or 50 KiB and reports tail truncation.",
    "After an early ready result, read again without input to collect later output that is still retained; carried_over identifies unread text already present when the call began.",
    "A completed read advances the cursor even if truncated or its response is lost; retrying the terminal read does not replay consumed output.",
    "Secret input or a recognized password-like prompt masks recorded arguments only, not program output.",
    "Close returns remaining output and removes the record; list reports this Shell's running or retained exited terminals without consuming text.",
  ],
  tests: [
    "test/terminal-tools.test.ts::start, send, list, and close follow the documented result shape",
    "test/terminal-transcript.test.ts::cleaner holds escapes split at every byte boundary until they complete",
    "test/terminal-transcript.test.ts::transcript flushes an incomplete trailing multibyte character on finish",
    "test/terminal-transcript.test.ts::transcript keeps stable absolute offsets and drops old text beyond its bound",
    "test/terminal-transcript.test.ts::delivery cursor advances on consume and survives truncation",
    "test/terminal-manager.test.ts::output after an early ready result carries over without replaying the first result",
    "test/terminal-pty.test.ts::bash: prompt, echo, environment, and working directory",
  ],
});

export const wait_outcome = new Scenario({
  summary: "Distinguish a waited timeout from a poll, an exit and cancellation.",
  involves: [workspace, execution, connection, ready], serves: [exchange],
  text: [
    "The start prompt and quiet interval become defaults; send may override either for one call, and an empty prompt is treated as omitted.",
    "The default quiet interval is 50 ms and each wait defaults to 10 seconds; a zero-second wait drains without blocking.",
    "Exit wins over readiness; the adapter reports exit code or signal and an end reason, rather than treating timeout or exit as a failed tool invocation.",
    "A timeout that waited reports no output, still arriving output, probable custom-prompt mismatch, or a stalled tail in both text and structured details.",
    "The classification reports observed timing and tail text, not the program's internal state.",
    "Consecutive waited timeouts accumulate elapsed time; a poll neither counts nor resets that streak.",
    "Cancelling send does not undo an input already written, stop the process or consume output; cancelling start closes the new terminal because the caller never received its ID.",
  ],
  tests: [
    "test/terminal-tools.test.ts::a timeout explains itself in the text the model reads and in details",
    "test/terminal-timeout.test.ts::a custom prompt that fails where the default rule would match is a probable mismatch",
    "test/terminal-manager.test.ts::a zero-second poll is neither explained nor counted, and does not reset the streak",
    "test/terminal-manager.test.ts::an aborted start closes the terminal because the caller never learns its ID",
  ],
});
