import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { read_activity } from "../requirements/observation.ts";
import { maintain } from "../requirements/product.ts";
import { connection, console_ui, engineering, observability } from "./map.ts";
import { public_api } from "./observation.ts";

export const application = new Decision({
  summary: "Ship an addressable client-rendered console with the server, not a second service or an Activity-only dashboard.",
  because: [read_activity, maintain],
  options: [
    new Rejected("Deploy a separate frontend or server-rendered application", "One origin and release already supply the authoritative API; no separate release lifecycle or SEO need justifies another server."),
    new Rejected("Make the first dashboard or a global client store own all browser state", "Links, request results and live ordering have distinct lifetimes and owners."),
  ],
  text: [
    "Activity is the initial feature under /console, not the namespace owner.",
    "React and TypeScript compose pages; CSS Modules and shared tokens style them.",
    "Registration of the console is optional.",
    "With WEB_PASSWORD set, the root redirects (302, no-store) to /console/; without it neither the redirect nor the browser app is mounted.",
    "The public read API is a separate mount.",
    "The browser uses same-origin relative URLs and no MCP token.",
    "Reader setup and HTTPS ingress are in the operator manual.",
    "Serve the HTML shell no-store, including direct links under /console; serve content-hashed build assets immutable for one year.",
    "Missing assets return 404; routes outside /console never fall back to its HTML.",
    "Production Express serves dist/web beside dist/server; an enabled compiled/production console requires its index at startup.",
    "Vite is not a second production process.",
    "For normal development, npm run dev uses scripts/dev.mjs to start the TypeScript server watcher before Vite.",
    "The server reports its actual listening port from src/main.ts; the launcher passes that loopback origin to web/vite.config.ts as the /api proxy target.",
    "The server's PORT setting is the only port authority for the normal development proxy.",
    "A standalone npm run dev:web needs an explicit MCP_SHELL_DEV_API_ORIGIN because there is no server watcher to report it.",
    "A browser mutation would require a new authority, request protection, audit, retry and confirmation policy.",
    "Reconsider the topology if releases split, server rendering serves a demonstrated need or live traffic must be bidirectional.",
  ],
  tests: ["test/observability-api.test.ts::Web Console remains independently Basic-authenticated",
    "test/observability-api.test.ts::local mode exposes headless observability API without enabling the Web Console"],
});

export const navigation = new Scenario({
  summary: "Bookmark a workspace, Shell or call; combine the live summary with retained history without redefining backend facts.",
  serves: [read_activity], involves: [connection, console_ui, engineering, observability, application, public_api],
  text: [
    "TanStack Router owns addresses and shareable search state: workspace cwd, Shell ID and tool-call ID.",
    "Components compose feature pages rather than hide their location in local state.",
    "TanStack Query owns fetched detail and pagination.",
    "Render payloads as text under the console's same-origin content policy.",
    "Web source depends on transport contracts, not backend implementation.",
    "Keep new features local until shared client state or cross-feature reuse actually requires a shared owner.",
  ],
  tests: ["web/src/features/activity/components/JsonDetail.test.tsx::renders tool-controlled payloads as text",
    "test/observability-api.test.ts::Web Console remains independently Basic-authenticated"],
});

export const follow_activity = new Scenario({
  summary: "Follow work by directory across reconnections, then open a Shell or call without mistaking live rows for retained history.",
  serves: [read_activity], involves: [console_ui, observability, application, public_api],
  text: [
    "Subscribe before taking the snapshot so subsequent events can queue while that snapshot is sent.",
    "An overfull queue ends only that subscription; EventSource reconnects to a fresh snapshot, without a durable cursor.",
    "The provider owns the stream across page changes; replacing the snapshot resets the browser's rows, their update flashes and its server-clock calibration.",
    "A queued event changes only the matching call and presence, not the calibrated clock.",
    "Repeated activity leaves an already active workspace in place; reactivation promotes it from earlier to the front.",
    "A local tick updates the display against server deadlines even on a quiet stream.",
    "Each card protects running calls first among its five visible rows.",
    "One formatter presents bounded input previews on cards and in history, ordering known arguments first without losing unknown ones.",
    "Finished events invalidate the matching Shell history and workspace inventory; Load more follows the API cursor without decoding it.",
    "Show the Shell's available live rows even when no retained page supplies them.",
    "Keep running rows first and use retained fields for completed duplicates by call ID, preserving any live update flash.",
    "Only completed rows marked payload-available offer a detail link; a previously available link can still expire before it is opened.",
  ],
  tests: [
    "test/activity-tracker.test.ts::openFeed snapshot and queued live event form one lossless handoff",
    "web/src/features/activity/activity-model.test.ts::keeps snapshot clock calibration when a delayed live event arrives",
    "web/src/features/activity/activity-model.test.ts::keeps active order stable, promotes from earlier, and expires by server-provided deadlines",
    "web/src/features/activity/activity-model.test.ts::shows at most five current-and-recent calls with running calls protected from recency eviction",
    "web/src/features/activity/format-tool-call.test.ts::keeps unknown arguments after known arguments in stable name order",
    "web/src/features/activity/activity-model.test.ts::projects bounded live calls by shell without leaking calls from sibling shells",
    "web/src/features/activity/activity-model.test.ts::keeps running calls first and returns completed duplicates to history authority",
    "web/src/features/activity/activity-model.test.ts::shows a live completed call until refreshed history contains it",
  ],
});

export const shell_live_call_overlay = new Debt({
  summary: "Shell detail can omit running calls when its workspace's recent-call window fills.",
  concerns: [console_ui, observability],
  text: [
    "Snapshot and reconnect rows are bounded per workspace before the browser groups them by Shell, so calls from sibling Shells can take up the window.",
    "Row omission does not change independent Shell presence or running counts, and retained history remains the source for completed call records.",
    "Measure concurrent workspace workloads if incomplete rows affect diagnosis; if the bound is material, give Shell detail a live projection based on running state rather than completed-call retention.",
  ],
});
