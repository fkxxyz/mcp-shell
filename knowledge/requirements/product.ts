import { Criterion, Feature, Goal, Quality, QualityKind, Story, User } from "../_meta.ts";

export const owner = new User({ summary: "A developer using their own machine through an MCP client." });
export const operator = new User({ summary: "A person operating the service: setting it up for trusted clients or inspecting activity through its read-only interface." });
export const host_work = new Goal({
  summary: "Let a trusted MCP client work in a developer's actual checkout and let its owner see that work.",
  text: "One process serves one host; a Shell names a working directory, not a separate account or a filesystem sandbox.",
});

export const access = new Feature({
  summary: "Connect to the same MCP service locally or through an authenticated remote connection.", serves: [host_work],
  excludes: [
    "Separate tenant accounts or permissions: remote registrations identify clients of one host owner.",
    "Issuing OAuth grants for other services: the protected resource is this MCP service.",
    "Sharing a transport session between server processes: a session belongs to the process that initialized it.",
  ],
});
export const tools = new Feature({ summary: "Work with named directories, files, commands, language servers and optional terminals through MCP.", serves: [host_work] });
export const inspect = new Feature({ summary: "Inspect running and completed tool activity without giving a reader a tool-execution interface.", serves: [host_work] });
export const maintain = new Quality({
  summary: "Keep development and verification within a single release unit.",
  kind: QualityKind.MAINT,
  target: "The repository verification command checks the server, browser and shared boundaries before release.",
});

export const reuse_directory = new Story({
  summary: "Resume work in a named directory after restarting the server.",
  of: tools, user: owner, want: "Refer to the same Shell by ID across calls and restarts.", so_that: "The working directory need not be supplied for every tool call.",
});
export const shell_identity = new Criterion({
  summary: "Reopening the Shell store resolves an existing ID to its original directory and does not reuse the last ID.",
  of: reuse_directory, tests: ["test/shell.test.ts::shell IDs persist and increase across store reopen"],
});
export const see_activity = new Story({
  summary: "Tell whether a Shell is currently active.",
  of: inspect, user: operator, want: "Distinguish work still running from a completed event.", so_that: "I can tell when a Shell is no longer active.",
});
export const running = new Criterion({
  summary: "A running invocation keeps the Shell active regardless of the last event's age.",
  of: see_activity, tests: ["test/activity-policy.test.ts::running activity stays active regardless of event age"],
});
export const quiet = new Criterion({
  summary: "With nothing running, activity expires exactly five minutes after the last event.",
  of: see_activity, tests: ["test/activity-policy.test.ts::activity presence expires exactly at the five-minute boundary"],
});
