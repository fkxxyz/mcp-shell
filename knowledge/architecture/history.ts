import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { read_activity } from "../requirements/observation.ts";
import { engineering, observability } from "./map.ts";

export const storage = new Decision({
  summary: "Index completed calls in SQLite and publish their full gzip payloads separately, with one count-based retention lifetime.",
  because: [read_activity],
  options: [
    new Rejected("Retain an append-only index and evict from a flat directory", "Keeping previews after payload eviction breaks the retention policy, and scanning file names scales with all retained calls."),
    new Rejected("Put large payloads in SQLite BLOBs", "Synchronous SQLite on the application's event loop is for compact indexed metadata; compression and payload I/O are asynchronous."),
    new Rejected("Add another database service or a byte-based limit", "One host already has SQLite and a call-count policy; revisit if count no longer bounds disk use or multiple writers are required."),
  ],
  text: [
    "The default owner-local tool-logs directory holds history.db and date-sharded payloads/; both may disclose host paths, commands, file contents or errors even though the HTTP reader cannot mutate them.",
    "The metadata commit makes a completed call visible: first rename its temporary gzip file into a UTC date shard, then insert the indexed summary and retire excess rows in one transaction, then unlink retired payloads.",
    "Publication in two media is not one atomic filesystem operation: a failed metadata commit or retired-file cleanup can leave an unlisted payload.",
    "A row retains the bounded input preview and declared client identity; full input, output or error is read by call ID from the indexed payload.",
    "Use indexed invocation start time, process-local sequence and call ID for deterministic oldest-first eviction and newest-first per-Shell pages, independent of completion order.",
    "The position is not a pointer into the bounded live feed.",
    "WAL with NORMAL synchronization trades durability of the most recent history on power loss for avoiding a blocking flush on every host action.",
    "The original local million-row comparison measured metadata transaction medians of 17.9 ms for DELETE/FULL, 6.0 ms for WAL/FULL and 0.04 ms for WAL/NORMAL; these are historical measurements, not an SLO.",
    "The end-to-end medians and p95s were 21/25 ms at one million rows before the change and 0.46/0.86 ms at 100,000 after it; the latter was not a matched million-row rerun.",
    "Revisit the trade if blocking writes, inaccessible orphan files or unindexed query dimensions become material.",
  ],
  tests: [
    "test/tool-history.test.ts::retention keeps newest calls by invocation start order when completion is out of order",
    "test/tool-history.test.ts::concurrent completions preserve the exact retention limit",
  ],
});

export const reopen = new Scenario({
  summary: "Restore retained calls and separately recover recent activity and session membership after an orderly restart.",
  serves: [read_activity], involves: [observability, storage],
  text: [
    "Shell existence belongs to the Shell store, not the history database.",
    "Record identified Shell use at invocation; at completion link its session and advance its latest event monotonically together before asynchronous full-history writes.",
    "Neither the usage relationship nor latest Shell event is subject to complete-call eviction; neither stores a running count or a session active flag.",
    "Both share history.db with the index: removing the database loses this activity continuity, not just payload lookups.",
    "Initialize the activity tables independently of payload setup/import; a failed history initialization stays degraded until process restart, not until the next call.",
    "A history failure does not replace either the original tool result or its error; an activity write failure remains explicit instead of reporting fabricated inactivity.",
    "Legacy import indexes only remaining complete gzip calls, reports and quarantines unreadable records once, and retires the old layout instead of keeping an alternate read path.",
    "Upgrade retained v1 events to last-Shell activity; keep older payloads unchanged when adding nullable client fields.",
    "The v4 upgrade backfills client-scoped Shell use from identified, resolved records before enforcing retention; missing or already retired associations cannot be inferred.",
    "Apply any lower count at startup, then seed only bounded recent summaries and still-relevant Shell activity into the live projection; no running work is restored.",
    "Startup in the current layout reads indexed metadata and evicts selected rows without enumerating all payload files; legacy import scans its old directory separately.",
  ],
  tests: [
    "test/tool-history.test.ts::legacy gzip payloads migrate once into sharded durable history",
    "test/tool-history.test.ts::lower retention converges existing durable history on startup",
    "test/tool-history.test.ts::failed history initialization stays degraded for the process instead of retrying",
    "test/observability-activity.test.ts::frozen schema v2 fixture upgrades in place without rewriting retained payloads",
    "test/session-activity.test.ts::frozen v3 history backfills client-scoped membership before retention runs",
    "test/session-activity.test.ts::membership and completion state survive history retention and restart",
    "test/session-activity.test.ts::payload failures preserve activity and original tool outcomes, including after restart",
  ],
});

export const storage_degradation_recovery = new Debt({
  summary: "Readable activity and retained-call pages do not show whether history persistence missed completed calls.",
  concerns: [observability, storage],
  text: [
    "Payload setup or writes can fail while the activity store and call index remain readable.",
    "Activity-store failures have their own `503 activity_unavailable` response.",
    "A successful page lists indexed calls, not the calls that should have been recorded.",
    "A call detail's `410 tool_call_payload_unavailable` describes one known call, not the coverage of a time span.",
    "A later successful write can resume recording without filling the gap.",
    "A failed initialization is a separate case and does not retry in the same process.",
    "Pay this before operators rely on retained history as a complete record of calls within the retention window.",
    "Close when a synthetic startup or write failure produces a documented, externally observable distinction between readable results and incomplete recording without changing original tool outcomes.",
    "Verify that the recovery procedure makes new writes observable after repair and any required restart, and identifies any missed interval instead of claiming it was restored.",
  ],
});

export const schema_upgrade_recovery = new Debt({
  summary: "Restoring an earlier release may leave it unable to open the upgraded observability database.",
  concerns: [observability, engineering],
  text: [
    "Startup upgrades the database in place, while a server rejects schema versions newer than it understands.",
    "The frozen v2 fixture proves forward upgrade, including a retained payload and last Shell activity, not that an earlier server can reopen the upgraded store.",
    "Switching release artifacts does not restore data; host tools can still succeed even when the durable observability store fails to open.",
    "The database contains history indexes and Shell activity and membership apart from the gzip payloads; removing it loses that continuity, and an older snapshot cannot contain activity recorded after it was taken.",
    "Pay this before relying on rollback across a schema-changing release.",
    "Close when a failed upgrade rehearsal can restore a coherent recovery point readable by the prior release, or demonstrates supported backward compatibility.",
    "Verify retained call metadata and matching payloads, durable Shell activity and membership, and SQLite WAL consistency; report any unrecoverable time span or failed recovery explicitly.",
  ],
});
