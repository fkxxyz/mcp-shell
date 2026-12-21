import { Debt, Node, Strategy } from "../_meta.ts";
import { access, host_work, inspect, maintain, reuse_directory, see_activity, tools } from "../requirements/product.ts";
import { SourcePart } from "../types.ts";

export const execution = new SourcePart({
  summary: "Coordinate host files, command lookup and child processes, including language servers and interactive terminals.",
  files: ["src/command-path.ts"], directories: ["src/host", "src/lsp", "src/terminal", "bin"],
  satisfies: [tools],
  text: [
    "Cross-tool path resolution and file-mutation coordination live in src/host/paths.ts and src/host/file-mutation-coordinator.ts.",
    "src/lsp/connection.ts owns child stdio and JSON-RPC; src/lsp/client.ts builds document and feature semantics on that port.",
    "The MCP-facing selector, reusable client manager and workspace-edit adapter are in src/tools/lsp.ts.",
    "LSP rename applies the returned workspace edit to files through the shared mutation coordinator, rather than only returning a list of suggested changes.",
    "src/terminal needs host process coordination and command policy, not the MCP, tool or observability modules.",
    "The manager owns the registry of Shell-scoped terminals and sweep; each terminal owns its child, busy state and deadline.",
    "The transcript owns decoding and cursor position without timers; prompt waiting owns the clock; keys map names to bytes.",
  ],
});
export const workspace = new SourcePart({
  summary: "Resolve Shell IDs, assemble bootstrap instructions and register tools that work in the requested checkout.",
  files: ["src/shell.ts", "src/shell-store.ts", "src/skills.ts"], directories: ["src/tools"],
  depends_on: [execution], satisfies: [tools, reuse_directory],
  text: [
    "Adapters in src/tools call host implementations and record through the injected recorder, not through HTTP.",
    "src/tools/basic.ts registers read, write, edit and bash from src/tools/basic; src/tools/apply-patch.ts owns structured patching.",
    "The shared invocation gate uses the basic drain primitive in src/runtime; the Shell store itself does not import tools or the activity reader.",
  ],
});
export const language_server_adapter_responsibilities = new Debt({
  summary: "The LSP tool adapter mixes server selection, shared client lifetime, workspace edits and MCP presentation.",
  concerns: [execution, workspace],
  text: [
    "The stdio connection and protocol client already have separate owners; application startup and shutdown own the shared manager, but its implementation sits beside tool registration in src/tools/lsp.ts.",
    "Changing discovery or launch, client reuse, workspace edits, or result formatting still exposes maintainers to unrelated logic in that adapter.",
    "Pay this when a change in one of those responsibilities requires reading or editing the others; module size alone is not a reason to split.",
    "Close when representative changes stay within their responsibility while preserving the shared client lifetime, coordinated workspace edits and tool results.",
    "The launch fixture exercises project-level Pi-style configuration; support or removal of project and user configuration inputs is a separate decision.",
  ],
});
export const directory_diagnostics_serial_waits = new Debt({
  summary: "Directory diagnostics wait on each file before starting the next.",
  concerns: [execution, workspace],
  text: [
    "In src/tools/lsp.ts, aggregateDiagnosticsForDirectory reuses one client for the capped file set and awaits each file before synchronizing the next.",
    "A file can wait for a pull response or a current push publication, so waits can add across the scan; the cost depends on the server and workspace.",
    "A push deadline without a matching publication is recorded as a file-processing error, not as an empty diagnostic result.",
    "Pay this when representative pull or push scans show material latency from serial waits; retain a file cap and avoid unbounded fan-out.",
    "Close with before-and-after latency evidence for bounded overlap and checks that both modes preserve deterministic results, per-file errors and cancellation behavior.",
  ],
});
export const upstream = new SourcePart({
  summary: "Connect the optional upstream services configured at startup and expose their advertised tools.",
  directories: ["src/upstream"], satisfies: [tools],
});
export const observability = new SourcePart({
  summary: "Record tool activity and expose live and historical read models through the versioned read-only API.",
  directories: ["src/observability", "src/api", "src/contracts"], satisfies: [inspect, see_activity],
  text: [
    "The recorder feeds the store, running-activity service and live tracker.",
    "The read path assembles those sources plus the Shell store in ObservabilityQuery; it does not call the MCP adapters.",
    "Server and browser share only transport DTOs across the Web source boundary.",
  ],
});
export const single_host_runtime = new Strategy({
  summary: "Compose host tools, transport sessions and activity readers in one service under the host owner.",
  because: [host_work, maintain],
  text: [
    "One runtime can drain the work it admitted and close its own stores without coordinating other servers; clients need not share the lifetime of that runtime.",
    "One process owns an installation's mutable session and authorization state; persisted grants do not coordinate multiple service processes.",
  ],
});

export const connection = new SourcePart({
  summary: "Compose the single process, validate configuration and own HTTP, authorization, transport sessions and shutdown.",
  files: ["mcp-shell.ts", "src/main.ts", "src/config.ts"],
  directories: ["src/http", "src/auth", "src/mcp", "src/runtime"],
  depends_on: [workspace, execution, upstream, observability], because: [single_host_runtime], satisfies: [access],
  text: [
    "mcp-shell.ts enters src/main.ts: load configuration, await createApp, then bind the listener.",
    "The entry point owns process signals; tools do not select the listener or authorize clients.",
    "src/http/app.ts composes the Express application and configures its JSON and form body parsers.",
    "Connection-mode policy belongs in configuration, listener selection and HTTP composition; mode changes alone do not change MCP session or tool contracts.",
    "Its stores, invocation gate, recorder, mutation coordinator, process supervisor and upstream set live across MCP sessions.",
    "The same skill catalog, LSP manager and terminal registry reach every session; tests may supply these three.",
    "src/mcp/routes.ts dispatches POST, GET and DELETE at /mcp.",
    "The session manager gives each initialized SDK Streamable HTTP transport its own MCP server; that server wires local and upstream tools, not a second set of application services.",
  ],
});
export const positional_runtime_wiring = new Debt({
  summary: "Shared tool dependencies are passed positionally through the startup probe, MCP sessions and tool registration.",
  concerns: [connection, workspace],
  text: [
    "createApp supplies the same ordered dependencies to its startup probe and to McpSessionManager, which forwards them to createMcpServer and on to tool registration.",
    "Adding a shared dependency changes signatures that only forward it and requires the probe and session paths to stay in sync.",
    "Pay this when the shared dependency list next changes; keep application-owned lifetimes and make each tool's dependencies explicit rather than adding a service locator.",
    "Close when startup and sessions share one assembly contract without repeating the dependency list, so adding a resource changes only its definition, composition and consumers.",
  ],
});

export const console_ui = new SourcePart({
  summary: "Present the API's activity records and updates in the bundled Web Console.",
  directories: ["web"], depends_on: [observability], satisfies: [inspect],
});
export const engineering = new SourcePart({
  summary: "Own development checks, packaging, deployment templates and the maintained project map.",
  directories: ["scripts", "test", "deploy", "docs", "knowledge"],
  files: [".gitignore", "AGENTS.md", "ARCHITECTURE-DOCUMENTATION-SYSTEM.md", "README.md", "archdoc.ts", "package-lock.json", "package.json", "tsconfig.json", "tsconfig.server.json"],
  satisfies: [maintain],
  text: [
    "Use a sibling ../mcp-shell-<topic> worktree on feat/<topic> for feature work so master stays clean.",
    "Remove a merged topic worktree once no more work is planned there.",
    "Bootstrap with the operator manual's npm install command so an inherited production environment does not omit the dependencies needed to watch, build and test.",
    "npm run build produces both release artifacts; npm start runs the compiled Node entry point without a TypeScript or Vite watcher.",
  ],
});
export const production_release_switch = new Debt({
  summary: "Production builds replace server and Web artifacts in place without a switch for the complete release.",
  concerns: [engineering, connection, console_ui],
  text: [
    "The build sequence clears and writes dist/web, then replaces dist/server and copies its command wrappers, although these outputs constitute one release.",
    "Direct start and the installed user unit point at the compiled entrypoint under the same checkout; the enabled console serves the neighboring Web output from disk.",
    "A failed build can leave an incomplete artifact set, and rebuilding a live checkout can serve browser files from a different build than the running server.",
    "Pay this when deployment needs recoverable updates; stage and verify the complete artifact set without introducing a separate frontend deployment.",
    "Close when a failed or interrupted build leaves the active release intact, activation selects the complete server and Web artifact set, and the previous known-good release can be restored explicitly.",
    "Restoring an artifact set does not restore the observability database or establish schema rollback compatibility.",
  ],
});
export const local_test_config_fixtures = new Debt({
  summary: "Local integration fixtures repeat their common application configuration.",
  concerns: [engineering],
  text: [
    "Local application fixtures repeat the command directories, state paths and terminal defaults; test/helpers.ts already shares the remote configuration, polling and process-liveness helpers.",
    "These copies make changes to common fields touch otherwise unrelated tests; tool history retention, unused command paths and upstream inputs vary by scenario.",
    "Pay this when a shared local configuration field next changes in several fixtures.",
    "Close when common local setup has one definition and scenario overrides stay explicit; keep the fake terminal backend, tool adapter and real PTY proofs separate where they establish different facts.",
  ],
});
export const service = new Node({
  summary: "One Node process on the owner's host serves MCP, its read API and the optional same-origin console assets.",
  runs: [connection, workspace, execution, upstream, observability],
  text: "The host operating system supplies files and runs commands and optional language servers outside the service process.",
});
export const browser = new Node({ summary: "The user's browser renders the console from the same release.", runs: [console_ui] });
export const migration = new Debt({
  summary: "Detailed architecture views and operating instructions still carry contracts not represented by checked objects.",
  concerns: [connection, workspace, execution, upstream, observability, console_ui, engineering],
  text: [
    "Give each contract one checked owner and let reader-facing documents link to it or render from it without redefining it.",
    "Retire the legacy navigator and its verification entry after transferring the remaining unique contracts and checks and replacing the inbound routes.",
  ],
});
