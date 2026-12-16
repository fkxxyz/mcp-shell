---
summary: "Defines the interactive terminal tool contract, output transcript, completion detection, lifecycle states, idle expiry, and shutdown behavior."
viewpoint: dynamic
stakeholders:
  - architect
  - developer
  - operator
concerns:
  - correctness
  - operability
  - security
  - maintainability
activities:
  - orient
  - change
  - diagnose
  - operate
  - assess
facets:
  domain:
    - host-tools
    - mcp-runtime
---

# Interactive Terminal Session

This view defines the runtime behavior of `terminal_start`, `terminal_send`, `terminal_close`, and `terminal_list`. The reasons for the shape are recorded in [Interactive Terminals](../09-architecture-decisions/interactive-terminals.md).

## Contract

All tools require `shell_id`. Defaults below are server-side; ranges are enforced before any input is written.

```ts
const waitOptions = {
  prompt:   z.string().optional(),                         // JavaScript RegExp source, see "Completion"
  quiet_ms: z.number().int().min(0).max(5_000).optional(), // default 50
  timeout:  z.number().finite().min(0).max(120).optional() // seconds, default 10; 0 drains without waiting
};

terminal_start({ shell_id, command, idle_timeout?, ...waitOptions })
terminal_send ({ shell_id, terminal_id, input?, keys?, secret?, ...waitOptions })
terminal_close({ shell_id, terminal_id })
terminal_list ({ shell_id })
```

- `command` runs through `/bin/bash -c` with the Shell root as working directory and the command-path policy applied. A terminal starts with `TERM=dumb`, `PAGER=cat`, 200 columns, and 10,000 rows.
- `terminal_start` stores `prompt` and `quiet_ms` as the terminal's defaults; `terminal_send` values override them for that call only. Its initial wait uses the same options, so the banner and first prompt are returned immediately.
- `idle_timeout` is in seconds. It defaults to `TERMINAL_IDLE_TIMEOUT` and may not exceed the larger of that default and 86,400.
- `terminal_send`:
  - `input` absent means nothing is sent: the call only waits or drains. `input: ""` presses Enter.
  - A present `input` is written followed by Enter, and may contain line breaks. It is limited to 4,000 UTF-8 bytes.
  - `keys` is sent after `input`. Each element is a key name (`Enter`, `Tab`, `Esc`, `Space`, `Backspace`, `Up`, `Down`, `Left`, `Right`, `Home`, `End`, `PageUp`, `PageDown`, or `C-<letter>`) or exactly one literal character. This is how text is sent without Enter and how `C-c` and `C-d` are sent.
  - `secret: true` marks the call's input and keys as secret for recording.
- `terminal_close` takes only the identifiers.

Results use the shared `{content: [text], details}` shape. `content` is the cleaned output text, or `(no output)` when there is none. Tail-truncated text ends with a footer line stating that earlier output was discarded. A timeout that actually waited appends its explanation as the last paragraph of `content`, because that is the part the model reads.

| `details` field | Applies to | Meaning |
|---|---|---|
| `terminal_id` | start, send, close | The terminal's identifier. |
| `status` | start, send, close | `ready`, `timeout`, or `exited`. |
| `exit_code`, `exit_signal` | when `exited` | Exit code, or the terminating signal name when a signal ended the process (`exit_code` is then omitted here and `null` in `terminal_list`). |
| `end_reason` | when `exited` | `process_exit`, `idle_timeout`, or `closed`. |
| `carried_over` | start, send | The returned text begins with output that arrived before this call. |
| `truncated` | start, send, close | The text was tail-truncated to 2,000 lines or 50 KiB, as for `bash`. |
| `timeout_diagnosis` | start, send, on a timeout that waited | Why the wait ended without a prompt: `kind`, `waited_ms`, `silent_ms`, `last_line`, `prompt`, `custom_prompt`, `consecutive_timeouts`, `total_waited_ms`. See "Timeout explanation". |
| `idle_deadline` | start, send, while running | ISO time at which the terminal expires unless touched. |

`terminal_list` returns, per terminal: `terminal_id`, `command`, `status`, `exit_code`, `end_reason`, `pid`, `started_at`, `last_activity_at`, `idle_deadline`, and `unread_bytes` (output produced since the last delivery). Only the Shell's own terminals are listed.

### Errors versus statuses

`timeout` and `exited` are statuses. Errors are limited to:

| Error | Cause |
|---|---|
| `terminal_not_found` | Unknown ID, an ID owned by another Shell, or an ID from before a restart. The message mentions restarts. |
| `terminal_busy` | Another `terminal_send` is waiting on the same terminal. The call fails immediately and writes nothing. |
| `terminal_exited` | `input` or `keys` sent to an exited or stopping terminal. A pure read is allowed. |
| `terminal_limit` | `terminal_start` at `TERMINAL_MAX_COUNT` with no exited record to evict. |
| `invalid_argument` | Oversized `input`, unknown key, invalid `prompt` expression, non-positive or excessive `idle_timeout`. |

Arguments are validated as a whole before the first byte is written, so a rejected call never partially executes.

## Output Transcript

Each terminal owns one transcript of its cleaned output:

- Bytes from the PTY are decoded as a UTF-8 stream; multibyte characters split across chunks are reassembled.
- ANSI escape sequences (CSI, OSC, character-set selection, two-character escapes) are removed by a stateful cleaner that holds a partial sequence until it completes. `\r\n` becomes `\n`; a lone `\r` is dropped rather than emulated.
- Cleaned text is appended with absolute offsets, so positions stay stable. The transcript keeps at most 1,048,576 characters; older text is dropped.
- A **delivery cursor** marks what has been returned to callers. Everything after it is undelivered.

## Completion

A call that sends input or only waits is governed by one rule.

1. Validate arguments, then mark the terminal busy and record `sendStart`, the transcript end at this moment. If undelivered text exists before `sendStart`, the result will be `carried_over`.
2. Write `input`, Enter, and `keys` as one write.
3. Choose the **match floor**, the earliest offset a prompt may start at:
   - If `input` has text and is not secret, find the first occurrence of its last non-empty line at or after `sendStart`. When found, the floor is the end of that echo. When not found (for example readline redraws a long line), the floor is `sendStart` and readiness additionally requires that a line break has appeared after `sendStart`, so a partial echo is not mistaken for a prompt.
   - With an empty input, keys only, or a secret input, the floor is `sendStart`.
   - With nothing sent, the floor is the delivery cursor, so leftover undelivered text can satisfy the rule immediately.
4. The terminal is **ready** when the last 512 characters at or after the floor match `(?:prompt)$` and no new output has arrived for `quiet_ms`. The default `prompt` is `[^\n]`: a non-empty last line with no trailing newline. A custom `prompt` is a JavaScript regular expression source; it does not need `$` and should not rely on `^`. An empty `prompt` means "not given", since models fill optional string parameters with `""` and an empty expression would match any output.
5. If the process exits first, the result is `exited`. If `timeout` elapses first, it is `timeout`. Neither is an error.
6. The result is the transcript from the delivery cursor to the end; the cursor advances to that end, even when the returned text is tail-truncated.

Output that arrives after a return stays in the transcript and is delivered by the next call. The matching window is bounded so that a pathological expression cannot stall the single server process.

An exited terminal keeps its transcript, so the final output can still be read.

### Timeout explanation

A timeout used to say only "no prompt yet", so a model repeated the same call and waited again at full cost. A timeout that actually waited now explains itself, both as the last paragraph of `content` and as `details.timeout_diagnosis`. A zero-second wait is a poll: it neither explains nor counts.

The explanation states the facts the terminal has — how long the call waited, which prompt was in use, how long ago output stopped and the last line of the program's output after the echo of the input — and then at most one possibility those facts support:

| `kind` | Condition | What it suggests |
|---|---|---|
| `no_output` | Nothing arrived after the echo | The program is busy or not waiting for input. |
| `still_output` | Output arrived less than a second before the end (or half of a shorter wait) | The program is busy. |
| `prompt_mismatch` | A custom prompt did not match, but the default rule would | The prompt is probably wrong. |
| `stalled` | Output stopped on something neither rule matches | Working silently, or waiting with another prompt. |

Consecutive timeouts of one terminal accumulate their count and total time, reported from the second one on; any other outcome resets them. The wording lives in the MCP adapter (`src/tools/terminal.ts`) and the classification in `src/terminal/timeout-diagnosis.ts`, so the runtime decides what happened and the adapter decides how to say it.

### Cancellation

Aborting the request (`extra.signal`) stops only the wait. The input is already written, the cursor does not move, and the process is untouched; the text is delivered by the next call as `carried_over`. For `terminal_start` the caller never receives the ID, so an aborted start also closes the terminal it created.

## Lifecycle

```text
running --process exit--> exited(process_exit) --5 min--> removed
running --idle deadline--> exited(idle_timeout) --5 min--> removed
running --terminal_close--> removed
exited  --terminal_close--> removed
```

- **Start.** The manager rejects the call when the server is closing or the count limit is reached (evicting the oldest exited record first), spawns the PTY, registers the process with `ProcessSupervisor`, and creates the record.
- **Idle.** `idle_deadline = last_activity_at + idle_timeout`. `last_activity_at` is set when a `terminal_send` begins and when it returns; a wait in progress is never idle. The program's own output is not activity. One unreferenced sweep timer, running only while any record exists, checks deadlines every five seconds. Expiry stops the process through the termination ladder and keeps the record as `exited(idle_timeout)`.
- **Close.** `terminal_close` stops the process, waits for exit within the ladder's bound, returns the remaining output, and removes the record. A `terminal_send` waiting at that moment returns `exited` with `end_reason: closed`; the remaining output goes to exactly one of the two callers.
- **Retention.** Exited records stay readable for five minutes and count toward `TERMINAL_MAX_COUNT` until removed.

### Termination ladder

`ProcessSupervisor.stop` sends `SIGHUP`, waits two seconds for the process to exit, then sends `SIGKILL` to the process group. Interactive bash ignores `SIGTERM` but exits on `SIGHUP` and forwards it to its background jobs, which is why `SIGHUP` is the graceful signal for terminals.

## Shutdown and Restart

`terminal_start` and `terminal_send` are shutdown-cancellable invocations: they only wait, so interrupting them is harmless. On application close, `TerminalManager` stops the sweep timer and refuses new terminals; the supervisor's close sends `SIGHUP` to every tracked terminal, waits one second, and sends `SIGKILL` to survivors, as defined in [Process Lifecycle](../08-cross-cutting-concepts/process-lifecycle.md).

A restart ends every terminal; `terminal_list` is empty afterward while Shells persist. A crash without cleanup also ends them, because the kernel hangs up the PTY session when the server's master descriptor closes.

## Recording

Each call is recorded like any Shell-aware tool. When `secret` is true, or the transcript tail matches a password prompt (`password`, `passphrase`, `passcode`, or `PIN` followed by a colon), the adapter records `[redacted]` for `input` and `keys` while sending the real values. Output is recorded unmodified.
