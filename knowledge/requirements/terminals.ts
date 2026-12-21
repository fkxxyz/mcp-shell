import { Criterion, Story } from "../_meta.ts";
import { owner, tools } from "./product.ts";

export const continue_program = new Story({
  summary: "Continue the same interactive program from a fresh MCP session while the host runtime is still running.",
  of: tools, user: owner,
  want: "Use the same Shell and terminal IDs rather than launch the program again.",
  so_that: "Reconnecting the client does not discard the interactive job.",
});
export const reconnect = new Criterion({
  summary: "After the client terminates its transport session, a newly initialized session can list and close the same running terminal in the original Shell.",
  of: continue_program, tests: ["test/terminal-tools.test.ts::reinitializing MCP retains the Shell and its running terminal"],
});
export const expiry = new Criterion({
  summary: "An idle terminal is stopped; unread final output remains briefly accessible, unless an explicit close or capacity eviction removes the record first.",
  of: continue_program, tests: [
    "test/terminal-manager.test.ts::idle terminals are hung up and kept as exited records until retention ends",
    "test/terminal-manager.test.ts::the count limit evicts the oldest exited record or fails with terminal_limit",
    "test/terminal-manager.test.ts::close of an exited terminal returns its unread output without signalling",
  ],
});

export const exchange = new Story({
  summary: "Drive an interactive program across calls and know whether another input is appropriate.",
  of: tools, user: owner,
  want: "Send a line or keys, or just read what the program printed, without starting it again.",
  so_that: "A prompt, a wait deadline or an exit can guide the next action without confusing those outcomes.",
});
export const single_write = new Criterion({
  summary: "Validate the whole send before one write; omitted input reads, empty input presses Enter and keys follow it without an extra Enter.",
  of: exchange, tests: [
    "test/terminal-manager.test.ts::invalid arguments are rejected before anything is written",
    "test/terminal-manager.test.ts::input absent writes nothing; empty input presses Enter; keys alone send no Enter",
    "test/terminal-manager.test.ts::a second send while one is waiting fails with terminal_busy and writes nothing",
    "test/terminal-manager.test.ts::send writes input with Enter and keys as one write, excludes the echo, and consumes output",
  ],
});
export const incremental_output = new Criterion({
  summary: "Deliver unread output once, carry late text into the next read, and keep a cancelled send's input and unread output intact.",
  of: exchange, tests: [
    "test/terminal-pty.test.ts::bash: output after a timeout is delivered by the next call as carried_over",
    "test/terminal-manager.test.ts::cancelling a send preserves its write and unread output without stopping the terminal",
    "test/terminal-tools.test.ts::long output is tail-truncated and reported as truncated",
  ],
});
export const recorded_input = new Criterion({
  summary: "Mark sensitive input and keys as redacted in tool history without changing the write; output is not scrubbed.",
  of: exchange, tests: ["test/terminal-tools.test.ts::secret calls and password prompts are recorded as [redacted] while the real input is written"],
});
