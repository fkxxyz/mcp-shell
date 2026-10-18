import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ToolCallRecorder } from "../observability/tool-call-recorder.js";
import type { ShellStore } from "../shell-store.js";
import type { Terminal, SendResult } from "../terminal/terminal.js";
import type { TerminalManager } from "../terminal/terminal-manager.js";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, truncateTail } from "./basic/text-limit.js";
import { invokeShellTool } from "./invoke.js";
import { toolOutputSchema } from "./output-schema.js";
import type { InvocationGate } from "./invocation-gate.js";
import { shellIdSchema } from "./shell.js";

const REDACTED = "[redacted]";

const terminalIdSchema = z.string().describe("Terminal ID returned by terminal_start");

const waitOptions = {
  prompt: z.string().optional().describe(
    "JavaScript regular expression source matching the end of the output when the program waits for input, " +
    "for example `\\(gdb\\) `. It is implicitly anchored to the end of the output: do not add `$`. " +
    "Default: any non-empty last line without a trailing newline, which fits shell, REPL, debugger, and " +
    "question prompts such as `Password:` or `(y/n)`. In terminal_send it overrides the value given to terminal_start for this call only.",
  ),
  quiet_ms: z.number().int().min(0).max(5_000).optional().describe(
    "Milliseconds without new output required after the prompt matches (default 50). Raise it for programs that pause mid-line.",
  ),
  timeout: z.number().finite().min(0).max(120).optional().describe(
    "Seconds to wait for the prompt (default 10). Keep it at 30 or less per call: on status timeout, call terminal_send " +
    "with no input to keep reading. 0 returns immediately with what is already available.",
  ),
};

const SHARED_RESULT =
  "Returns the new output and a status: ready (the program appears to wait for input), timeout (no prompt yet; call " +
  "terminal_send with no input to continue), or exited. Output is delivered once and cannot be re-read; output that " +
  "arrives after a call returns is delivered by the next call with carried_over set. Output is tail-truncated to " +
  "2000 lines or 50KB.";

export function registerTerminalTools(
  server: McpServer,
  invocations: InvocationGate,
  shells: ShellStore,
  recorder: ToolCallRecorder,
  terminals: TerminalManager,
) {
  server.registerTool("terminal_start", {
    description:
      "Start an interactive program on a pseudo-terminal: a debugger (gdb), an ssh login, a language REPL, a database shell, " +
      "or an installer that asks questions. Prefer `bash` for any command that runs to completion without input. " +
      "The command runs through /bin/bash -c in the Shell working directory with TERM=dumb and PAGER=cat. " +
      "Returns a terminal_id plus the banner and first prompt; continue with terminal_send. " +
      "Always call terminal_close when finished: a terminal that no terminal_send touches for idle_timeout seconds " +
      "(server default, normally 1800) is stopped, and the number of terminals is limited. gdb needs `set pagination off` first. " +
      "Prefer SSH keys over typing passwords. " + SHARED_RESULT,
    inputSchema: {
      shell_id: shellIdSchema,
      command: z.string().describe("Command to run through /bin/bash -c, for example `gdb -q ./app`, `python3 -q`, or `ssh host`"),
      idle_timeout: z.number().finite().optional().describe(
        "Seconds without any terminal_send before the terminal is stopped (server default, normally 1800; at most 86400 or the server default if larger)",
      ),
      ...waitOptions,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    outputSchema: toolOutputSchema,
  }, async (input, extra) => invokeShellTool(
    invocations,
    recorder,
    shells,
    "terminal_start",
    input,
    async (shell) => {
      const { terminal, result } = await terminals.start(shell.id, shell.cwd, { ...input, signal: extra.signal });
      return present(terminal, result);
    },
    { shutdownCancellable: true },
  ));

  server.registerTool("terminal_send", {
    description:
      "Type into a running terminal and wait for its next output. `input` is submitted with Enter; `keys` are sent after it " +
      "(use keys alone to type without Enter, or for C-c and C-d). With neither, it only waits for or drains more output. " +
      "Only one terminal_send may wait on a terminal at a time. " + SHARED_RESULT,
    inputSchema: {
      shell_id: shellIdSchema,
      terminal_id: terminalIdSchema,
      input: z.string().optional().describe(
        "Text to type, always followed by Enter; may contain line breaks. Omit to send nothing; \"\" presses Enter. " +
        "At most 4,000 bytes: for more, use `write` and the program's own load command.",
      ),
      keys: z.array(z.string()).optional().describe(
        "Keys sent after input without Enter: Enter, Tab, Esc, Space, Backspace, Up, Down, Left, Right, Home, End, PageUp, " +
        "PageDown, C-<letter> such as C-c or C-d, or exactly one literal character.",
      ),
      secret: z.boolean().optional().describe(
        "Set true when input or keys contain a secret such as a password, so tool history records them as [redacted]. " +
        "Output is still recorded as is. Prefer SSH keys over passwords.",
      ),
      ...waitOptions,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
    outputSchema: toolOutputSchema,
  }, async (input, extra) => invokeShellTool(
    invocations,
    recorder,
    shells,
    "terminal_send",
    redactSend(terminals, input),
    async (shell) => {
      const { terminal, result } = await terminals.send(shell.id, input.terminal_id, { ...input, signal: extra.signal });
      return present(terminal, result);
    },
    { shutdownCancellable: true },
  ));

  server.registerTool("terminal_close", {
    description:
      "End a terminal (hang-up, then kill if it does not exit) and return its remaining output. " +
      "Call this when you are done with a terminal. Works on exited terminals too.",
    inputSchema: {
      shell_id: shellIdSchema,
      terminal_id: terminalIdSchema,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    outputSchema: toolOutputSchema,
  }, async (input) => invokeShellTool(invocations, recorder, shells, "terminal_close", input, async (shell) => {
    const { terminal, ...result } = await terminals.closeTerminal(shell.id, input.terminal_id);
    return present(terminal, result, false);
  }));

  server.registerTool("terminal_list", {
    description:
      "List this Shell's terminals, running and recently exited, with status, pid, idle_deadline, and unread_bytes " +
      "(output produced since it was last delivered).",
    inputSchema: {
      shell_id: shellIdSchema,
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    outputSchema: toolOutputSchema,
  }, async (input) => invokeShellTool(invocations, recorder, shells, "terminal_list", input, async (shell) => {
    const list = terminals.list(shell.id);
    const result = {
      content: [{ type: "text" as const, text: list.length ? JSON.stringify(list, null, 2) : "(no terminals)" }],
      details: { terminals: list },
    };
    return { content: result.content, structuredContent: result };
  }));
}

/** Records `[redacted]` instead of input and keys when the call is secret or follows a password-like prompt. */
function redactSend(terminals: TerminalManager, input: Record<string, unknown>): Record<string, unknown> {
  if (input.input === undefined && input.keys === undefined) return input;

  let secret = input.secret === true;
  if (!secret && typeof input.shell_id === "number" && typeof input.terminal_id === "string") {
    try {
      secret = terminals.get(input.shell_id, input.terminal_id).awaitingSecret();
    } catch {
      // An unknown terminal fails the call itself; there is nothing to redact.
    }
  }
  if (!secret) return input;

  const redacted = { ...input };
  if (input.input !== undefined) redacted.input = REDACTED;
  if (input.keys !== undefined) redacted.keys = REDACTED;
  return redacted;
}

function present(terminal: Terminal, result: SendResult, includeCarriedOver = true) {
  const { text, truncated } = truncateTail(result.text);
  const footer = `[Output truncated to the last ${DEFAULT_MAX_LINES} lines / ${DEFAULT_MAX_BYTES / 1024} KiB; earlier output was discarded.]`;
  const shown = truncated ? `${text}\n\n${footer}` : text;

  const details: Record<string, unknown> = {
    terminal_id: terminal.id,
    status: result.status,
  };
  if (terminal.exited) {
    if (terminal.exitSignal) details.exit_signal = terminal.exitSignal;
    else details.exit_code = terminal.exitCode;
    details.end_reason = terminal.endReason;
  } else {
    details.idle_deadline = new Date(terminal.idleDeadline).toISOString();
  }
  if (includeCarriedOver) details.carried_over = result.carriedOver;
  details.truncated = truncated;

  const content = [{ type: "text" as const, text: shown || "(no output)" }];
  return { content, structuredContent: { content, details } };
}
