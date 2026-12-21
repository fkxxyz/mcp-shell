import { Criterion, Story } from "../_meta.ts";
import { inspect, operator, see_activity } from "./product.ts";

export const read_activity = new Story({
  summary: "Read live activity and retained call history from a monitor or the bundled console.",
  of: inspect, user: operator, want: "Query the same versioned interface without calling host tools.",
  so_that: "My monitor can run without a browser and can update independently of the server.",
});

export const poll_or_stream = new Criterion({
  summary: "Polling and opening a live stream expose the same bounded current model; the stream then follows call lifecycle events.",
  of: read_activity, tests: [
    "test/observability-api.test.ts::MCP tool calls appear in v1 activity, Shell status, history, detail, and SSE",
    "test/observability-api.test.ts::local mode exposes headless observability API without enabling the Web Console",
  ],
});

export const session_presence = new Criterion({
  summary: "The aggregate covers only sessions directly associated with this Shell; it neither changes own-Shell presence nor follows transitive links.",
  of: see_activity, tests: ["test/observability-api.test.ts::Shell session activity aggregates client-scoped use and survives restart with broken history"],
});

export const availability = new Criterion({
  summary: "Unavailable activity is a service error, not an empty or inactive result; queries do not replace the host tool's result.",
  of: read_activity, tests: ["test/observability-api.test.ts::activity storage failure returns 503 without replacing host tool results or history"],
});

export const resume_reading = new Criterion({
  summary: "After a reader disconnects or falls behind, reopening the feed supplies a new current snapshot rather than a replay of missed events.",
  of: read_activity, tests: [
    "test/activity-tracker.test.ts::activity feed closes when pending events exceed its bounded queue",
    "web/src/features/activity/activity-model.test.ts::treats snapshots as a quiet baseline and revisions only live call events",
  ],
});

export const detail_lifetime = new Criterion({
  summary: "A recent summary can outlive its payload; report unavailable detail instead of reconstructing it from a preview.",
  of: read_activity, tests: ["test/tool-history.test.ts::a live summary can outlast its retained payload without reconstructing call detail"],
});

export const retained_pages = new Criterion({
  summary: "A Shell reader can continue a retained history page across an orderly restart, even when the live projection no longer holds its calls.",
  of: read_activity, tests: [
    "test/tool-history.test.ts::history survives restart with input previews and durable cursor pagination",
    "test/tool-history.test.ts::durable Shell history remains queryable beyond the live activity window",
  ],
});
