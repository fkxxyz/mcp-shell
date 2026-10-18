---
summary: "Decomposes mcp-shell into configuration, HTTP/auth, MCP session, durable Shell, tool, command-policy, and logging responsibilities."
viewpoint: static
stakeholders:
  - architect
  - developer
concerns:
  - architecture-coherence
  - correctness
  - maintainability
activities:
  - orient
  - change
  - diagnose
  - assess
facets:
  domain:
    - whole-system
    - access-and-transport
    - mcp-runtime
    - host-tools
    - observability
---

# System Decomposition

## Composition Root

`mcp-shell.ts` delegates to `src/main.ts`. `src/main.ts` loads configuration, constructs the HTTP application, chooses the listener, and is the sole process-signal owner. It waits for both application cleanup and HTTP-server close during shutdown.

The listener host is profile-dependent here rather than in the MCP implementation.

## Configuration (`src/config.ts`)

Owns:

- `~/.mcp-shell/` paths;
- parsing the server env file;
- optional shell-environment sourcing;
- command-path construction;
- validation of required server configuration;
- parsing exact HTTPS OAuth resource aliases for remote mode;
- optional `WEB_PASSWORD`, which enables the Basic-authenticated `/console/*` Web Console and is also accepted as a read-only API credential;
- optional `OBSERVABILITY_TOKEN`, which enables Bearer access to the remote `/api/v1/*` read-only Observability API without requiring the Web Console; and
- optional `TERMINAL_MAX_COUNT` and `TERMINAL_IDLE_TIMEOUT`, which bound interactive terminals.

`AppConfig` is mode-dependent: local mode carries the shared runtime configuration only, while remote mode additionally requires OAuth/public-base-url settings. Shell roots are runtime data created through `create_shell`, not server configuration.

## HTTP and Authorization (`src/http/`, `src/auth/`)

`src/http/app.ts` composes Express middleware and protocol routers. A process-wide request admission gate is installed before body parsing so shutdown can reject every new route uniformly while admitted requests remain drainable. The application runtime owns shared runtime resources such as the `SkillCatalog`, `LSPServerManager`, and `TerminalManager`, creating one default instance of each per application runtime (or accepting injected instances for isolated composition such as tests) and passing those same instances through MCP session construction.

`src/auth/` owns:

- OAuth discovery and authorization/token routes;
- statically registered OAuth client configuration and per-client redirect/credential validation;
- authorization parameter and PKCE validation;
- one accepted-resource policy covering the primary public base URL plus configured aliases;
- authorization-code exchange, client-bound token issuance, refresh, and removal-based grant revocation;
- persisted authorization state;
- bearer middleware and tool-log actor derivation.

In the local profile, this block is not on the `/mcp` request path; in remote profile its responsibilities remain unchanged.

The OAuth client YAML is loaded once at startup and is separate from the general `env` file. It is validated before the listener starts; configuration changes take effect on restart. Legacy single-client environment settings are accepted only while the client YAML is absent so existing token state can be migrated to its known client ID.

## MCP Runtime (`src/mcp/`)

`McpSessionManager` owns the in-process map from MCP session IDs to `StreamableHTTPServerTransport` instances. It creates one `McpServer` per newly initialized session, enters a non-reopenable closing state during shutdown, prevents late initialization from escaping transport cleanup, closes standalone SSE streams during quiescence, and closes all transports after admitted requests drain.

`createMcpRouter` maps HTTP `POST`, `GET`, and `DELETE` at `/mcp` to the resolved transport and attaches tool-log context.

`createMcpServer` owns server construction and delegates tool registration.

## Durable Shell State (`src/shell.ts`, `src/shell-store.ts`)

`ShellStore` owns `~/.mcp-shell/shells.db`. Shell rows are addressed directly by integer `shell_id`; bounded `cwd` queries support the activity read model without making tool logs authoritative for Shell existence. SQLite `INTEGER PRIMARY KEY AUTOINCREMENT` makes committed IDs monotonically increasing and never reused within one mcp-shell installation.

`create_shell` requires an accessible absolute directory, reads `~/.agents/AGENTS.md` as global guidance when present, reads a root `AGENTS.md` as project guidance when present, discovers global and Shell-root `.agents/skills` entries, commits the Shell, and returns its ID plus concise bootstrap instructions. Skill bodies are not injected; only valid skill names and descriptions are listed. Global guidance is returned before project guidance so the more specific project rules can override it. Neither `AGENTS.md` nor skill contents are copied into the database.

A Shell is independent from an MCP session and from project identity. Multiple Shells may have the same `cwd`; each remains a distinct durable execution context. There is no MCP operation to list or close Shells.

## Skill Catalog (`src/skills.ts`)

`SkillCatalog` owns global skill discovery and loading under `~/.agents/skills`, plus per-Shell project discovery under `<shell cwd>/.agents/skills`. It recursively walks directories, follows directory and `SKILL.md` symlinks including targets outside the skill root, and tracks real directories/files within each source to terminate cycles and avoid duplicate physical traversal. A valid `SKILL.md` requires YAML frontmatter with non-empty string `name` and `description`; malformed, unreadable, or otherwise invalid entries are diagnosed and skipped without failing the catalog.

Traversal is deterministic: each directory's entries are sorted by JavaScript string ordering and processed in order with immediate depth-first recursion. Global skills are scanned first; Shell-local skills are scanned second, so a valid local name overrides a global name. Every valid discovery updates the catalog by frontmatter `name`, so a later valid discovery replaces an earlier skill with the same name and emits a diagnostic identifying the shadowed source. Final summaries are sorted by name for presentation. Discovery and loading rescan the filesystem rather than persisting or caching skill state.

The `skill` tool uses exact case-sensitive name matching and optionally accepts `shell_id` to resolve the persisted Shell root and include its project skills. Without `shell_id`, it preserves global-only behavior; it never selects another project's skills. It returns the full current `SKILL.md` plus the real path of the logical containing directory. For a symlinked `SKILL.md`, relative resources therefore remain based on the directory where that `SKILL.md` was discovered; for a symlinked skill directory, that directory resolves to its target.

## Host Tools (`src/tools/`)

Tool registration is modular:

- `skill.ts`: lazy loading of one global or Shell-scoped skill;
- `basic.ts`: MCP registration for application-owned `read`, `write`, `edit`, and `bash` implementations under `src/tools/basic/`;
- `apply-patch.ts`: structured patch application;
- `read-image.ts`: image inspection;
- `terminal.ts`: MCP registration and adapters for `terminal_start`, `terminal_send`, `terminal_close`, and `terminal_list`: schemas, tool descriptions, Shell-aware invocation, secret redaction for recorded input, and result formatting. Runtime behavior lives in `src/terminal/`;
- `lsp.ts`: LSP server/config selection, reusable-client management, workspace-edit application, result formatting, and MCP registration for definition, reference, symbol, diagnostic, and rename operations.

`src/lsp/connection.ts` owns the stdio child connection and JSON-RPC framing/request lifecycle. `src/lsp/client.ts` owns LSP initialization, advertised/server capabilities, document synchronization, feature requests, and diagnostic convergence. Normal successful progress follows observable protocol/process state rather than fixed readiness sleeps: optional feature calls follow server capabilities, pull diagnostics use `diagnosticProvider`, and push-only diagnostics wait for a matching current-document publication with a bounded failure deadline.

Shell-aware tools require `shell_id`, resolve it through `ShellStore`, and root relative operations at that Shell's `cwd`. An unknown ID is rejected instead of falling back to process or server working directory. Tools do not decide network exposure or authorization.

`src/tools/invocation-gate.ts` owns process-wide tool admission and active-invocation counting. `src/tools/invoke.ts` is the shared Shell-aware invocation boundary and enters that gate before Shell resolution or tool-call recording. `create_shell` and `skill`, which are not Shell-aware invocations, enter the same gate directly. Shutdown therefore has one tool-work boundary without making observability responsible for lifecycle correctness.

`src/runtime/drain-gate.ts` provides the narrow close-admission-and-drain primitive shared by HTTP and tool lifecycle boundaries. `src/host/paths.ts` owns shared host-path resolution. `FileMutationCoordinator` provides process-local serialization for structured file mutations without claiming filesystem locking. `ProcessSupervisor` owns registered child processes. It tracks a minimal `SupervisedProcess` (pid, process-group flag, graceful signal, liveness, exit promise), which a plain `ChildProcess` satisfies through an adapter, and provides `stop(process, graceMs)`: graceful signal, bounded wait, then `SIGKILL` of the process group. Application shutdown gives active tools three seconds to finish naturally, then the supervisor applies `stop` to everything tracked, using one second of grace, with process-group `SIGTERM` for tool children and `SIGHUP` for terminals. `LSPServerManager` owns the reusable LSP-client pool and its idle lifecycle. LSP server selection prepares one launch specification from the detected workspace, server-specific environment, LSP supplemental paths, and application command policy; `LspClient` starts the already-resolved executable through the stdio connection and advances protocol state from actual responses/notifications. These resources are application-owned and shared across MCP sessions rather than process-global or session-local.

## Interactive Terminals (`src/terminal/`)

The runtime for long-lived interactive programs. It depends only on `src/host/` and `src/command-path.ts`; it never imports `tools/`, `mcp/`, or `observability/`. Behavior is defined in [Interactive Terminal Session](../06-runtime-view/interactive-terminal-session.md); rationale is in [Interactive Terminals](../09-architecture-decisions/interactive-terminals.md).

- `pty.ts`: the four-member `PtyProcess` port (pid, byte-delivering data callback, exit callback, write, kill), the adapter over `@lydell/node-pty`, and the startup availability probe. It is the only module that imports the PTY backend.
- `transcript.ts`: streaming UTF-8 decoding, ANSI cleaning, the bounded cleaned transcript with absolute offsets, and the delivery cursor. It has no timers.
- `keys.ts`: the closed key-name table and conversion to bytes.
- `prompt-wait.ts`: the completion rule, with an injectable clock so it can be tested deterministically.
- `terminal.ts`: one terminal: its PTY, transcript, running/exited state, busy guard, input limit, and idle deadline.
- `terminal-manager.ts`: the registry of terminals and exited records, Shell ownership, the count limit, the idle sweep and exited-record retention, process registration with `ProcessSupervisor`, and the closing state.

The manager is created by `src/http/app.ts` with the application runtime. When the PTY backend cannot load, the manager reports itself unavailable and `terminal_*` tools are not registered; the rest of the server is unaffected.

## Upstream MCP Proxy (`src/upstream/`)

- `config.ts`: parsing and validation of optional `~/.mcp-shell/upstreams.yaml`, including rejection of non-HTTP schemes, embedded credentials, and self-reference;
- `connection.ts`: one shared Streamable HTTP client per upstream, reconnect-on-next-call after transport failure, and timeout mapping;
- `proxy.ts`: startup tool-list fetch, conversion of upstream JSON Schema, registration of proxied tools through the invocation gate, and result bounding.

Startup fails if an upstream is unreachable or a proxied tool name collides with another tool. See `09-architecture-decisions/upstream-mcp-proxy.md`.

## Command Policy (`src/command-path.ts`, `bin/`)

`applyCommandPath` pins user command overrides first and repository command wrappers second. `resolveExecutable` resolves a command against the exact cwd and effective environment used for execution, including platform-specific executable rules. The repository wrappers currently bound `rg`, `grep`, `find`, and `fd` unless `--unsafe` is supplied.

## Observability (`src/observability/`)

`ToolCallRecorder` owns the recorded invocation lifecycle. `ActivityService` owns authoritative process-local running Shell calls and derives Shell/session point presence. `ObservabilityStore` owns durable completed-call history, latest completed per-Shell activity, and persistent client-scoped session/Shell usage relationships. It provides independent activity and full-history write paths within the existing SQLite database. `ActivityTracker` owns the bounded live/recent projection, workspace presence, and subscribers. `activity-policy.ts` owns the five-minute active rule. `ObservabilityQuery` composes API read models from those authorities.

Complete call payloads remain gzip-compressed in date-sharded files while `history.db` stores compact indexed metadata and bounded previews. Startup reads only the bounded recent summary window needed for Activity bootstrap; retained Shell history remains queryable independently of that live/recent window.

The activity projection groups calls by Shell root `cwd` while preserving `shell_id` as execution-context identity. Running calls are process-local; completed Shell lifecycle time and usage relationships are persisted independently of payload writes and complete-call retention. Session identity combines the unique declared client name with the logical session ID. Shell-to-session queries aggregate directly related sessions' member Shells without recursively merging sessions. Logging and activity failures preserve original tool semantics; failed activity state produces explicit unavailable responses.

## Shared API Contracts (`src/contracts/`)

`src/contracts/` owns JSON/SSE DTO shapes shared by the server and bundled Web Console. These types describe the versioned transport contract without exposing Express, React, SQLite, `ActivityTracker`, `ShellStore`, or other implementation objects. External compatibility is protected by black-box API tests rather than by assuming shared TypeScript types constrain independent consumers.

## Observability API and Web Console (`src/api/`, `src/http/`, `web/`)

The read-only Observability API is served from `/api/v1/*` on the existing application listener. In local mode it follows the loopback-only trust boundary and is mounted without another credential. In remote mode it is mounted when `OBSERVABILITY_TOKEN` or `WEB_PASSWORD` supplies read authority; it accepts the dedicated Bearer token and configured Web Basic credential. Neither authorizes `/mcp`.

The Web Console SPA is served independently from `/console/*` when `WEB_PASSWORD` is configured. `GET /` then provides an unauthenticated, non-cacheable `302` convenience redirect to `/console/`; when the Web Console is disabled, the root remains unmounted. The browser consumes the same `/api/v1/*` contract as external monitors and scripts.

`web/src/app/` owns application composition and routing; `web/src/features/` owns feature behavior; route modules compose feature pages; `web/src/lib/` contains narrow browser infrastructure. Components stay feature-local until demonstrated cross-feature reuse.

The backend activity policy owns the five-minute active/deadline semantics. The framework-independent browser Activity model owns only stable ACTIVE/EARLIER ordering and uses server-provided `active_until` for local expiry. TanStack Query owns paged reads; completed SSE events invalidate affected Shell/workspace queries.

Production serves Vite's content-hashed assets from `dist/web/` and the compiled server from `dist/server/`. SPA fallback is limited to `/console`; missing assets, API paths, MCP paths, and OAuth paths never fall through to `index.html`.

## Dependency Direction

```text
main -> config + http/app
http/app -> auth + mcp + shell-store + skills + observability + api/v1
mcp -> tools + shell-store + skills + tool-call-recorder + host coordination
shell -> shell-store + skills
tools -> shell-store + skills + tool-call-recorder + host coordination
tool-call-recorder -> observability-store + activity-service + activity-tracker
activity-service -> observability-store + activity-policy
api/v1 -> observability-query + activity-tracker
observability-query -> shell-store + observability-store + activity-service + activity-tracker + activity-policy
tools/lsp -> lsp + command-path
lsp/client -> lsp/connection
basic/read-image -> command-path
web -> shared contracts + /api/v1 HTTP/SSE only
```

Authorization may annotate request context for logging, but tool implementations do not depend on OAuth protocol services.
