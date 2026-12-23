import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { access, reuse_directory, see_activity } from "../requirements/product.ts";
import { continue_program } from "../requirements/terminals.ts";
import { connection, execution, observability, workspace } from "./map.ts";

export const session_reclamation = new Decision({
  summary: "Drop an MCP session idle for 30 minutes when another one opens, releasing its reference without closing its transport.",
  because: [access],
  options: [
    new Rejected("Keep every session until DELETE or shutdown", "Clients that never send DELETE then grow the service's memory without bound."),
    new Rejected("Close the expired transport", "Closing aborts handlers still running for a client that only disconnected, which can kill a long host command."),
    new Rejected("Cap the session count and evict the least recently used", "A client opening one session per call would push out sessions that other clients still use."),
    new Rejected("Serve MCP statelessly", "Later calls would lose the client name given at initialization, and the standalone server stream would go away."),
    new Rejected("Sweep on a timer", "Sessions accumulate only when one is opened, so that is the only moment reclaiming is needed."),
  ],
  text: [
    "Measured 2026-12-23: 5,042 live sessions at about 252 KB of heap each held 1.29 GB after ChatGPT's openai-mcp opened one per tool call for 27 hours.",
    "A session is in use while any of its HTTP responses is open, including the standalone GET stream.",
    "A request naming no session gets 400; one naming an unknown or dropped session gets 404, on which an MCP client initializes again.",
    "A client that holds no stream, stays quiet past the limit and ignores 404 has to be reconnected by its user.",
    "Reconsider if a session gains state that must survive a quiet period.",
  ],
  tests: [
    "test/mcp-session.test.ts::an idle session is dropped when another opens while a streaming one stays",
    "test/mcp-session.test.ts::dropping a session leaves a command running after its client disconnected",
  ],
});

export const reconnect_or_restart = new Scenario({
  summary: "Recover the right handle: a transport session, a Shell directory and a running terminal have different lifetimes.",
  involves: [connection, workspace, execution, session_reclamation], serves: [reuse_directory, continue_program],
  text: [
    "Only an initialize POST without a session ID can open a Streamable HTTP session; ordinary calls name the existing session with mcp-session-id.",
    "An ordinary POST without a live transport session is rejected instead of opening one.",
    "Ending or dropping a transport session leaves its Shells and terminals.",
    "After server restart initialize again; transport IDs are not persisted.",
    "Client logical-session hints group activity records; they do not identify the transport or own its Shells.",
    "A Shell is a durable directory handle, not a process: SQLite allocates increasing IDs without reusing committed IDs in that store.",
    "Distinct IDs can name the same directory; reuse the handle, not the directory name.",
    "Look up a supplied Shell ID by primary key; reject an unknown ID rather than choosing another directory.",
    "MCP exposes no list or close operation for Shells.",
    "Reopening the same store restores the directory handles, not program state.",
    "The application, not the transport, owns the terminal registry.",
    "terminal_list resolves by Shell; terminal_send and terminal_close need that shell_id and terminal_id.",
    "Application shutdown stops supervised terminals; after restart the fresh registry lists none and rejects old IDs as terminal_not_found.",
    "No transcript replay across restart is promised.",
  ],
  tests: [
    "test/terminal-tools.test.ts::reinitializing MCP retains the Shell and its running terminal",
    "test/shell.test.ts::shell IDs persist and increase across store reopen",
    "test/session-activity.test.ts::only a resolved Shell is linked by a failed invocation",
    "test/terminal-manager.test.ts::shutdown stops running terminals and a fresh manager rejects their old IDs",
  ],
});

export const shell_registry_growth = new Debt({
  summary: "The durable Shell registry accumulates directory handles without a retirement path.",
  concerns: [workspace, observability],
  text: [
    "The Shell store appends one compact row per creation, even for a known directory; activity expiry and complete-call retention do not remove these handles.",
    "Primary-key lookup serves a known ID; read-only HTTP pages filter by directory without a directory index, so limiting the page size does not bound the number of registry rows examined.",
    "Revisit when registry size or representative directory-page latency is measured to be material; diagnose them separately since indexing changes the listing cost, not retention.",
    "Close the measured cost without invalidating existing handles unless the owner explicitly changes their persistence contract.",
  ],
});

export const terminal_expiry = new Scenario({
  summary: "A wait timing out, the terminal going idle and the Shell becoming inactive are three different events.",
  involves: [execution, observability], serves: [continue_program, see_activity],
  text: [
    "A terminal_send wait timeout returns control without ending the process.",
    "An accepted terminal_send call, including a read without input, resets the idle clock when it starts and finishes; a wait in progress is exempt.",
    "Program output alone does not extend the deadline.",
    "The startup defaults for TERMINAL_MAX_COUNT and TERMINAL_IDLE_TIMEOUT come from src/config.ts.",
    "TERMINAL_IDLE_TIMEOUT sets the default in seconds; terminal_start may override it with a positive idle_timeout up to the larger of that default and 24 hours.",
    "TERMINAL_MAX_COUNT bounds running and retained records together; when full, evict the oldest exited record or refuse a new start.",
    "One five-second sweep runs while records exist.",
    "On a sweep after expiry, stop the process with end reason idle_timeout; unread output stays available until retention ends on a later sweep, explicit close or capacity eviction.",
    "Exit retention is five minutes, separate from the idle deadline.",
    "Separately, the activity display uses running tool invocations and the time of the last Shell event.",
    "Its five-minute quiet window does not terminate a terminal or delete the durable Shell.",
  ],
  tests: [
    "test/terminal-manager.test.ts::late output after a timeout is delivered by the next call as carried_over",
    "test/terminal-manager.test.ts::idle terminals are hung up and kept as exited records until retention ends",
    "test/terminal-manager.test.ts::a terminal with a wait in progress is never idle, and sends restart the idle clock",
    "test/activity-policy.test.ts::activity presence expires exactly at the five-minute boundary",
  ],
});
