import { Scenario } from "../_meta.ts";
import { read_activity } from "../requirements/observation.ts";
import { see_activity } from "../requirements/product.ts";
import { connection, observability, workspace } from "./map.ts";

export const attribution = new Scenario({
  summary: "Attribute a call to the resolved Shell and, when reported, its client and logical session.",
  involves: [connection, workspace, observability], serves: [see_activity],
  text: [
    "The request boundary snapshots transport session, actor and declared client information for the invocation; tools and the history store do not parse vendor hints.",
    "The transport's clientInfo.name is a declared client label, not an authenticated principal.",
    "The optional OpenAI adapter prefers a valid params._meta openai/session value, falling back to x-openai-session, and prefixes either with openai:.",
    "A valid conflict keeps metadata and emits at most one warning per process without either value; absent or invalid hints and batch requests have no logical session.",
    "Treat this opaque client-supplied correlation value as sensitive; it is not an access credential or a promise of stable identity.",
    "Membership requires both the client name and a logical session, and a resolved Shell; the same logical hint from two names is not one session.",
    "ShellStore owns creation time, ID and root; workspace grouping uses its normalized absolute cwd without further realpath resolution or a separate durable workspace.",
    "Shell-aware tools resolve the ID before recording the operation; failing work on a valid Shell counts, but a positive unknown ID is recorded without a cwd or membership.",
    "A create_shell start can report the requested absolute directory, but it associates the new Shell ID only on success.",
    "Neither a child changing directory nor an idle open terminal changes the Shell's root or keeps a tool invocation running.",
  ],
  tests: [
    "test/client-identity.test.ts::OpenAI _meta is canonical, with header fallback for missing or invalid metadata",
    "test/client-identity.test.ts::conflicting valid hints prefer _meta and only emit a redacted warning",
    "test/client-identity.test.ts::malformed, oversized or ambiguous identity hints never invent sessions",
    "test/tool-history.test.ts::concurrent invocations keep independent client identity through live and retained success/error",
    "test/session-activity.test.ts::only a resolved Shell is linked by a failed invocation",
    "test/observability-api.test.ts::Shell session activity aggregates client-scoped use and survives restart with broken history",
  ],
});

export const completion = new Scenario({
  summary: "Publish tool presence separately from its payload, without changing the original success or error.",
  involves: [observability, workspace], serves: [read_activity, see_activity],
  text: [
    "The recorder gives each invocation one ID, start time and sequence; its bounded preview limits depth, length and width without interpreting tool-specific inputs.",
    "Redaction of sensitive terminal input happens before recording; a preview is not a general redaction policy.",
    "Before execution, ActivityService registers resolved work and membership, then ActivityTracker publishes the started event.",
    "On success or error the service advances the latest Shell completion time monotonically and removes this invocation from the running index in one synchronous transition.",
    "The tracker updates its workspace projection before asynchronous history persistence; a completed row can therefore exist while detail is still pending.",
    "Only after persistence settles does the recorder publish the finished event with payload availability, then return the original outcome.",
    "Running IDs and projection queues are process-local; recent completed calls are capped at the lower of history retention and 10,000.",
    "Shell presence is tracked independently of recent cards so removing a row need not end activity.",
    "An activity read or write failure latches unavailable for this process; later successful writes do not prove missing activity has been restored.",
    "A tool log is a best-effort record: history publication failure alone does not invalidate presence or replace the tool's result or error.",
    "The recorder reports the first history publication failure to stderr and suppresses repeats until a write succeeds.",
  ],
  tests: [
    "test/input-preview.test.ts::input preview bounds strings, collection width, and nesting depth",
    "test/session-activity.test.ts::completion is visible while full history persistence is still pending",
    "test/session-activity.test.ts::running calls are counted by invocation and completion time cannot move backwards",
    "test/session-activity.test.ts::activity write failure remains visible even after subsequent storage recovery",
    "test/activity-tracker.test.ts::snapshot keeps shell activity facts beyond the per-workspace recent-call window",
    "test/tool-history.test.ts::history persistence failure never replaces tool success or the original tool error",
  ],
});
