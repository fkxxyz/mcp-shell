import { Debt, Node } from "../_meta.ts";
import { access, inspect, maintain, reuse_directory, see_activity, tools } from "../requirements/product.ts";
import { SourcePart } from "../types.ts";

export const connection = new SourcePart({
  summary: "Compose the single process, validate configuration and own HTTP, authorization, transport sessions and shutdown.",
  files: ["mcp-shell.ts", "src/main.ts", "src/config.ts"],
  directories: ["src/http", "src/auth", "src/mcp", "src/runtime"],
  satisfies: [access],
});
export const workspace = new SourcePart({
  summary: "Resolve Shell IDs, assemble bootstrap instructions and register tools that work in the requested checkout.",
  files: ["src/shell.ts", "src/shell-store.ts", "src/skills.ts"], directories: ["src/tools"],
  satisfies: [tools, reuse_directory],
});
export const execution = new SourcePart({
  summary: "Coordinate host files, command lookup and child processes, including language servers and interactive terminals.",
  files: ["src/command-path.ts"], directories: ["src/host", "src/lsp", "src/terminal", "bin"],
  satisfies: [tools],
});
export const upstream = new SourcePart({
  summary: "Connect the optional upstream services configured at startup and expose their advertised tools.",
  directories: ["src/upstream"], satisfies: [tools],
});
export const observability = new SourcePart({
  summary: "Record tool activity and expose live and historical read models through the versioned read-only API.",
  directories: ["src/observability", "src/api", "src/contracts"], satisfies: [inspect, see_activity],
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
});
export const service = new Node({
  summary: "One Node process on the owner's host serves MCP, its read API and the optional same-origin console assets.",
  runs: [connection, workspace, execution, upstream, observability],
});
export const browser = new Node({ summary: "The user's browser renders the console from the same release.", runs: [console_ui] });
export const migration = new Debt({
  summary: "Detailed architecture views and operating instructions still carry contracts not represented by checked objects.",
  concerns: [connection, workspace, execution, upstream, observability, console_ui, engineering],
  text: "Transfer unique claims and checks before removing their prose, inbound routes and finally the legacy navigator; do not maintain a second architecture authority.",
});
