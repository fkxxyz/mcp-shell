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
