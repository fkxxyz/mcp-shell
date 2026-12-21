import { HttpClientRole } from "../types.ts";
import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { read_activity } from "../requirements/observation.ts";
import { see_activity } from "../requirements/product.ts";
import { connection, console_ui, observability } from "./map.ts";

export const public_api = new Decision({
  summary: "Serve one versioned, read-only HTTP contract to scripts and the same-origin Web Console.",
  because: [read_activity],
  options: [
    new Rejected("Let the browser own an unversioned or private API", "External clients release independently; two interfaces or two activity policies would drift."),
    new Rejected("Give a monitor MCP execution authority", "Inspecting retained activity does not require calling tools or changing the host."),
    new Rejected("Deploy another API platform or configurable activity windows", "One listener, one release and one server interpretation meet the present requirement."),
  ],
  text: [
    "The server owns /api/v1, independent of serving /console.",
    "These GET resources cannot execute tools, alter settings, manage Shells or delete logs.",
    "The operator manual lists the routes and configuration.",
    "A local loopback service can be read directly; remote access requires an observability reader and HTTPS ingress.",
    "The read credential is distinct from MCP authority.",
    "JSON and SSE are not cached.",
    "UTC timestamps use ISO 8601; query errors carry error.code and error.message.",
    "Return pagination cursors unchanged.",
    "Never infer an ID, time or sequence from them.",
    "Add optional fields or resources compatibly.",
    "Removing or renaming fields, changing types, identifiers, route meaning or the client interpretation of cursors requires a new version or explicit migration.",
    "Revisit this boundary before adding mutation, cross-origin access or multiple reader scopes, or if delivery, compatibility or isolation needs outgrow the existing listener.",
  ],
  tests: [
    "test/observability-api.test.ts::local mode exposes headless observability API without enabling the Web Console",
    "test/observability-api.test.ts::MCP tool calls appear in v1 activity, Shell status, history, detail, and SSE",
  ],
});

export const reader = new HttpClientRole({
  summary: "A monitor, script or browser console reads activity without a tool-execution interface.",
  adapter: "src/api/v1/router.ts", uses: [observability, public_api],
});

export const read_models = new Scenario({
  summary: "Read the current projection, ask about one Shell or related sessions, or page retained calls.",
  involves: [observability, connection, console_ui, public_api], serves: [read_activity, see_activity],
  text: [
    "A poll or the first SSE snapshot reports bounded current workspaces, recent Shells and call summaries, not an exhaustive historical log.",
    "The open stream follows started and finished events, not durable replay.",
    "Running status describes tool calls, not the terminal registry; retained calls may show a terminal tool result, but only MCP terminal_list enumerates the current Shell records.",
    "Read pages or call detail for retained history and payloads.",
    "The console projects the server's facts: it can update order, refresh on a deadline or invalidate history, not replace the activity policy.",
    "The server supplies active, active_until and server_time.",
    "A running call has no fixed deadline; when the last call finishes the quiet window starts at the latest completion, not invocation start.",
    "The server marks activity inactive at the exact deadline; active_window_ms is information, not a client-side calculation.",
    "Running state is process-local; last event and session relationships outlive retained call payloads.",
    "One point query reports a Shell's own activity; the session query returns only shell_id, active, active_until and server_time.",
    "A logical session is (declared client name, client_session_id), not a transport or authenticated identity.",
    "For a shared Shell include all directly associated sessions' member Shells, not their neighbours' other sessions.",
    "A running member yields no deadline; otherwise take the maximum member deadline.",
    "Known but unassociated returns false with no deadline.",
    "A failed activity store yields 503 activity_unavailable rather than a partial snapshot: a new stream receives a JSON error before headers; an established stream ends if it encounters unavailable state.",
    "Payload/history availability and activity availability are distinct.",
  ],
  tests: [
    "test/observability-api.test.ts::Shell session activity aggregates client-scoped use and survives restart with broken history",
    "test/observability-activity.test.ts::latest Shell activity survives call retention and store restart",
    "test/session-activity.test.ts::sessions use the composite client identity and include first-time running Shells",
    "test/activity-policy.test.ts::activity presence expires exactly at the five-minute boundary",
    "web/src/features/activity/activity-model.test.ts::keeps active order stable, promotes from earlier, and expires by server-provided deadlines",
  ],
});

export const external_compatibility_baseline = new Debt({
  summary: "The versioned observability API has no independently retained wire contract checked against new releases.",
  concerns: [observability, public_api],
  text: [
    "The shared DTOs and same-revision Web client describe current shapes.",
    "Existing tests catch current field, pagination and stream regressions, not all changes to what an older external client expects.",
    "Server, DTOs, bundled client and test assertions can change together and pass while removing or redefining wire behavior an independently released client still uses.",
    "The frozen SQLite fixtures check database upgrades, not the HTTP contract.",
    "Keep one small released v1 reference, independent of the candidate's DTOs and expectations, for representative JSON fields and nullability, opaque cursor round trips and end of pagination, and the SSE snapshot and call-event lifecycle.",
    "Close when a compatible addition passes and changing a required field, pagination behavior or SSE lifecycle fails the separate compatibility check even if the current client and behavior tests changed with the server.",
  ],
});

export const terminal_inventory = new Debt({
  summary: "A read-only observer cannot tell which terminals are still running without an MCP client or separate host inspection.",
  concerns: [observability, public_api],
  text: [
    "The terminal registry lives in the process outside call-based observability, so a completed tool call need not mark the end of the terminal it used.",
    "Idle expiry and the count limit bound retained terminal records; add a read-only per-Shell list if operators regularly need to diagnose stuck terminals without MCP.",
  ],
});
