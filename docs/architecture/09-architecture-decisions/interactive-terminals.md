---
summary: "Records the decision to add interactive terminal tools backed by a PTY, with heuristic completion detection, idle-bounded lifetimes, and supervised hang-up termination."
viewpoint: decision
stakeholders:
  - architect
  - developer
  - operator
concerns:
  - architecture-coherence
  - correctness
  - security
  - operability
  - maintainability
  - rationale
activities:
  - orient
  - change
  - assess
  - decide
  - operate
facets:
  domain:
    - host-tools
    - mcp-runtime
---

# Interactive Terminals

## Decision State

Accepted and implemented.

## Context

`bash` runs one command to completion with stdin closed. It cannot drive programs that wait for input: debuggers, `ssh` logins and password prompts, language REPLs, database shells, and installers that ask questions. Agents need a way to start such a program, send input, and read the result across several tool calls.

Two properties of interactive programs shape the design:

- Their output never reaches EOF between turns, and a prompt is ordinary text in the byte stream. Completion can only be inferred, as `expect` and `pexpect` do.
- They need a real terminal. `ssh` reads secrets from `/dev/tty`, shells print no prompt without a tty, and libc fully buffers stdout when it is a pipe.

Authority does not change: `bash` already grants arbitrary execution as the server user. This decision is the reassessment that [Application-Owned Core Host Tools](application-owned-core-host-tools.md) reserved for interactive or PTY Shell sessions.

## Decision

### Concept and names

A **Terminal** is a live, process-local program attached to a pseudo-terminal and owned by one Shell. It is identified by an opaque `terminal_id` such as `t_7k2m9q`.

The word "session" is deliberately avoided: it already means MCP transport session and client logical session in this system. Terminal IDs are not integers, so an ID held by an agent from before a restart can never silently address a different terminal after it.

### Tool surface

Four tools, all requiring `shell_id` and all running through the shared Shell-aware invocation path:

- `terminal_start`: run a command through `/bin/bash -c` in the Shell root on a new PTY, then wait like `terminal_send`.
- `terminal_send`: write optional `input` (always submitted with Enter) and optional `keys`, then wait for output. With neither, it only waits or drains.
- `terminal_close`: end a terminal and return its remaining output.
- `terminal_list`: list the Shell's terminals.

`terminal_start` and `terminal_send` share wait options `prompt`, `quiet_ms`, and `timeout`. `terminal_start` also takes `idle_timeout`; `terminal_send` takes `secret`. Exact parameters, results, and error behavior are defined in [Interactive Terminal Session](../06-runtime-view/interactive-terminal-session.md).

The surface is deliberately small. There is no `cwd`, `env`, `cols`, or `rows` parameter: the command can `cd` or set variables inline, as with `bash`, and a terminal cannot be resized. There is no `terminal_read`; a send with nothing to send is the read. There is no `signal` or `force` parameter on close.

### Completion detection

The server cleans the output stream (ANSI sequences removed, line endings normalized, UTF-8 decoded as a stream) into a transcript, then reports a terminal as `ready` when the **tail** of the transcript matches the prompt pattern and no new output has arrived for `quiet_ms` (default 50 ms).

- The prompt pattern is implicitly anchored at the end of the transcript, so callers never write `$`, and a prompt-like string in the middle of output cannot match.
- The default pattern is `[^\n]`: the tail is a non-empty line without a trailing newline. Prototypes recognized shell, Python, gdb, SQLite, and Node prompts as well as `Password:` and `(y or [n])` questions, none of which a fixed pattern would cover; only bash and Python have regression tests. `prompt` is an optional refinement.
- An echo anchor keeps the echoed input from being mistaken for a prompt; when the echo cannot be located (for example when readline redraws a long line), a fallback rule applies.
- Timeout is a status, not an error. Output that arrives after an early return or timeout is delivered by the next call and marked `carried_over`.
- A timeout that waited explains itself: how long the call waited, which prompt was in use, where the output stopped, and at most one possibility the facts support, with consecutive timeouts accumulating. A bare "no prompt yet" made a model repeat the same call and wait again at full cost, and the most common cause is a prompt that does not match the end of the output. A zero-second wait is a poll and is neither explained nor counted.

The terminal environment is `TERM=dumb` and `PAGER=cat` on top of the normal command-path policy, because `dumb` suppresses bracketed-paste and cursor sequences. Terminal size is fixed at 200 columns by 10,000 rows: programs such as gdb paginate by row count.

### Lifetime and limits

Terminals live in process memory and end on restart, like MCP sessions.

- **Idle timeout.** A terminal that no `terminal_send` has touched for `idle_timeout` seconds is stopped. The default is `TERMINAL_IDLE_TIMEOUT` (1800 seconds); `terminal_start` may override it up to the larger of that default and 24 hours. There is no "never expires" value. The program's own output does not count as activity, and a terminal with a wait in progress is never idle.
- **Count limit.** `TERMINAL_MAX_COUNT` (default 8) bounds all terminal records, running or exited. Starting a terminal when the bound is reached evicts the oldest exited record, and fails if none exists.
- **Exited records** stay readable for five minutes, so an agent whose terminal expired or crashed reads the final output and the reason rather than "unknown terminal".
- **Memory.** Each transcript is bounded to 1,048,576 characters, so the whole feature has a hard memory ceiling.
- **Input.** One `input` is limited to 4,000 bytes because the tty line discipline silently truncates canonical-mode lines at 4,096 bytes. Larger payloads go through `write` and the program's own load command.

### Process supervision

`ProcessSupervisor` becomes the single owner of external-process termination and stops depending on `ChildProcess`. It tracks a minimal `SupervisedProcess` (pid, process-group flag, graceful signal, liveness, exit promise), and gains `stop(process, graceMs)`: graceful signal, bounded wait, then `SIGKILL` of the process group. `close()` is `stop` applied to everything tracked.

Terminals use **`SIGHUP` as the graceful signal**. Interactive bash ignores `SIGTERM`, and `SIGHUP` is what a terminal emulator sends when its window closes: bash exits and forwards the hang-up to its background jobs. `terminal_close`, idle expiry, and shutdown share this one termination ladder (`SIGHUP`, bounded wait, `SIGKILL`). Existing `bash` and image children keep `SIGTERM`.

If the server dies without cleanup, the kernel closes the PTY master and hangs up the whole session, so terminals do not outlive a crashed server.

### PTY backend

The backend is `@lydell/node-pty`, pinned to an exact version and isolated behind a four-member `PtyProcess` port (pid, data callback delivering bytes, exit callback, write, kill). Only `src/terminal/pty.ts` imports it.

It ships prebuilt N-API binaries through per-platform optional packages and has no install scripts, so `npm ci`, `npm install --include=dev`, and `service:install` need no compiler toolchain, and a Node upgrade does not require a rebuild. The addon is loaded dynamically at startup. If it cannot load (installed with `--omit=optional`, unsupported platform, Windows), a single warning is logged, the `terminal_*` tools are not registered, and the rest of the server runs normally.

Terminal tools are POSIX-only and use `/bin/bash`, as `bash` does.

The backend is pinned to a prerelease, so an upgrade is a deliberate change validated by `test/terminal-pty.test.ts` and the terminal case in `test/shutdown-process.test.ts`. Both skip when the addon cannot load, so a skipped run proves nothing.

### Observability and secrets

All four tools are ordinary recorded Shell-aware calls: history, the Web Console, and the Observability API need no change. Live terminals are not an activity source: Shell activity still derives only from calls, so an idle gdb leaves its Shell inactive five minutes after the last call.

Tool history persists inputs, so passwords sent through `terminal_send` would be stored. The tool adapter records a redacted input when the call sets `secret: true` or when the transcript tail looks like a password prompt (`password`, `passphrase`, `passcode`, or `PIN` followed by a colon). The recorder is unchanged: the adapter passes it a redacted copy while executing with the real value. Output is recorded as for `bash`; it is not scrubbed. Tool descriptions steer agents toward SSH keys.

### Placement

The runtime lives in `src/terminal/`, separate from the MCP adapter in `src/tools/terminal.ts`. The runtime depends only on `src/host/` and `src/command-path.ts`, never on `tools/`, `mcp/`, or `observability/`. This follows the `src/lsp/` boundary but avoids its outcome, where the manager grew inside the adapter.

## Alternatives Rejected

### `node-pty` from source

Rejected. Version 1.1.0 ships no Linux prebuilds, so installation runs `node-gyp rebuild` and needs a compiler, make, and Python. That would tie every `npm ci` and deployment to a toolchain.

### A Python `pty` helper process

Rejected for now. It avoids a native addon but adds a process layer and a framing protocol to own. The `PtyProcess` port keeps it available if the addon becomes unmaintained.

### tmux

Rejected. Sessions could outlive a restart and a human could attach, but tmux yields screen snapshots instead of a byte stream and adds an external dependency. Surviving restarts conflicts with the process-local lifetime this system already has.

### A terminal emulator for TUI programs

Rejected for now. Full-screen programs (vim, `gdb -tui`) are out of scope. A headless emulator can be added behind the transcript later.

### Plain pipes

Rejected: no `/dev/tty`, no prompts, and fully buffered output.

### Two-window completion (completion plus verification)

Rejected after prototyping. With the prompt anchored to the end of the transcript, a single rule (tail matches and the stream is quiet) is equivalent, halves latency, and removes the rescan-after-false-positive logic.

### Requiring `prompt`

Rejected. The generic rule works across the programs tried and also catches questions no fixed pattern would. Making `prompt` mandatory would push every agent into guessing regular expressions.

### Disabling echo or stripping echo from results

Rejected. Readline programs and remote shells echo regardless of termios `ECHO`, and stripping would require reliable alignment. The echo is located only to exclude it from prompt matching.

### `SIGTERM` as the default close signal

Rejected: interactive bash ignores it, so every close would wait out the grace period and end in `SIGKILL`, which leaks job-controlled background processes.

### `pty_*` names and `session_id`

Rejected for the collision with existing session terminology and because "pty" names an implementation rather than the agent's intent.

### Separate `terminal_read`, `cwd`, `env`, `cols`/`rows`, `enter`, `force`

Rejected as surface without a demonstrated need; each has an existing expression (a send with nothing to send, inline `cd` and variables, `keys`, the fixed termination ladder).

### Persisting terminals across restart

Rejected. Process-local lifetime matches MCP sessions, and a recovered terminal could not be trusted to be the program the agent believes it is.

## Consequences

- Agents gain interactive programs without a new authority model.
- A terminal left open is bounded in time (idle timeout), count (`TERMINAL_MAX_COUNT`), and memory (transcript cap).
- Prompt detection is heuristic. A program that stalls mid-line longer than `quiet_ms` is returned early as `ready`; the remainder arrives as `carried_over`. A precise `prompt` or larger `quiet_ms` is the remedy.
- The timeout explanation reports what the terminal observed, not what the program is doing: `stalled` offers two readings and picks neither.
- Delivered output is consumed: it cannot be re-read, and a response lost in transit loses that output.
- `SIGKILL` stops only the leader's process group, so job-controlled background processes can survive that stage. The `SIGHUP` stage normally prevents it.
- Lone carriage returns are dropped rather than emulated, so progress bars arrive as concatenated text.
- Live terminals are visible to the agent through `terminal_list` but not through the Observability API or Web Console.
- Tests cover the cleaner (split escapes and multibyte characters), transcript bounds and cursor, completion detection including echo fallback, key and argument validation, busy and exited behavior, idle expiry and retention, count limits, supervisor stop and hang-up termination, secret redaction, backend-unavailable registration, and a small set of real-PTY integration tests against bash and Python.

## Reassessment

Reassess if full-screen programs become a requirement, if completion heuristics prove inadequate for important programs, if the PTY addon becomes unmaintained or unavailable on a supported platform, if operators need to see live terminals in the Web Console, or if terminals must survive restarts.
