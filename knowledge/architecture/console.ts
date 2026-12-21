import { Decision, Rejected, Scenario } from "../_meta.ts";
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
    "Development starts the server first.",
    "Its announced loopback origin supplies Vite's /api proxy target, not a second hard-coded server port.",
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
    "Native EventSource updates a feature-local ordering model; completed calls invalidate the corresponding history queries, not a manually written copy of retained records.",
    "Display a live completed summary until history supplies the matching call; thereafter the retained record wins.",
    "Render payloads as text under the console's same-origin content policy.",
    "Web source depends on transport contracts, not backend implementation.",
    "Keep new features local until shared client state or cross-feature reuse actually requires a shared owner.",
  ],
  tests: ["web/src/features/activity/activity-model.test.ts::keeps running calls first and returns completed duplicates to history authority",
    "web/src/features/activity/components/JsonDetail.test.tsx::renders tool-controlled payloads as text",
    "test/observability-api.test.ts::Web Console remains independently Basic-authenticated"],
});
