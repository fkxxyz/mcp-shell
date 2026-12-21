# Engineering and operating notes

## What This Project Does

This repository contains a small, single-process local-or-remote MCP server with an optional read-only Web Console. It combines MCP Streamable HTTP, mode-dependent OAuth, durable host-tool state, observability, and browser inspection in one Node application.

The MCP server exposes application-owned file and shell tools, a structured patch tool, six LSP tools, and four interactive terminal tools. Authorized callers can read and modify host files and execute arbitrary shell commands as the server process user. Treat access tokens as full host-user access.

## Architecture

- `mcp-shell.ts` is a compatibility entry point that delegates to `src/main.ts`.
- `src/main.ts` is the composition root and process lifecycle entry point.
- `src/config.ts` loads and validates runtime configuration.
- `src/http/app.ts` assembles the Express application and owns application-level cleanup.
- `src/auth/` contains OAuth protocol logic, static client-registration loading, client-bound token state, bearer middleware, and HTTP routes.
- `src/mcp/` contains MCP server construction, Streamable HTTP session management, and MCP routes.
- `src/api/` owns the versioned read-only Observability API and its remote read-credential boundary.
- `src/observability/` owns the unified tool-call lifecycle, durable completed-call history plus independent latest Shell activity, backend active policy, bounded live activity projection, and observability read models.
- `src/contracts/` owns shared JSON/SSE DTO shapes for the versioned Observability API without exposing backend implementation objects.
- `src/tools/` contains modular MCP registrations and tool adapters. `basic.ts` registers application-owned `read`, `write`, `edit`, and `bash` implementations under `src/tools/basic/`; `apply-patch.ts` owns structured patching, while `lsp.ts` owns LSP server/config selection, reusable-client management, workspace-edit application, formatting, and MCP presentation.
- `src/lsp/` contains the reusable LSP runtime boundaries: `connection.ts` owns stdio/JSON-RPC lifecycle, while `client.ts` owns initialization, capabilities, document synchronization, feature requests, and diagnostics convergence.
- `src/upstream/` proxies optional unauthenticated Streamable HTTP upstreams: `config.ts` validates `upstreams.yaml`, `connection.ts` shares one client per upstream, and `proxy.ts` registers their startup-fetched tools. See `docs/architecture/09-architecture-decisions/upstream-mcp-proxy.md`.
- `src/host/` contains narrow cross-tool host mechanisms for path resolution, structured file-mutation coordination, and supervised child-process lifecycle. `ProcessSupervisor` tracks any `SupervisedProcess` (including PTY terminals) and owns the single graceful-signal, wait, `SIGKILL` termination ladder.
- `src/terminal/` is the interactive terminal runtime: the `PtyProcess` port and `@lydell/node-pty` adapter (`pty.ts`, the only importer), the cleaned bounded transcript (`transcript.ts`), key names (`keys.ts`), the completion rule (`prompt-wait.ts`), one terminal (`terminal.ts`), and the registry with limits, idle expiry, and retention (`terminal-manager.ts`). It depends only on `src/host/` and `src/command-path.ts`. `src/tools/terminal.ts` is its MCP adapter. See `docs/architecture/09-architecture-decisions/interactive-terminals.md` and `docs/architecture/06-runtime-view/interactive-terminal-session.md`.
- `web/` is the React + TypeScript Web Console built by Vite. TanStack Router owns routes, TanStack Query owns request-derived server state, and the Activity feature keeps SSE/live ordering logic feature-local.
- `docs/architecture/` contains architecture Views and navigation/governance metadata.
- `archdoc.ts` is the architecture documentation navigator and structural validator.
- Express handles HTTP routes and form/JSON parsing.
- `@modelcontextprotocol/sdk` implements the MCP server and Streamable HTTP transport.
- OAuth authorization codes, access tokens, and refresh tokens are held in memory and persisted to `~/.mcp-shell/state.json` using atomic rename. Remote OAuth clients are configured in `~/.mcp-shell/oauth-clients.yaml`; client secrets stay out of the process environment. The config and state directory/files are created with restrictive permissions.
- MCP transports are kept in a process-local map keyed by MCP session ID. Restarting the process ends active sessions; persisted OAuth tokens remain valid while their client registration remains configured.

## Architecture Workflow

To consult the remaining architecture views, start with:

```sh
bun archdoc.ts --help
```

Use `archdoc` to discover the Views relevant to the task before reviewing or changing implementation:

```sh
bun archdoc.ts choices --stakeholder developer
bun archdoc.ts views --stakeholder developer --concern <concern> --activity <activity> --facet domain=<domain> [--viewpoint <viewpoint>]
```

Choose valid values and reachable combinations from `choices`. Read the relevant returned Markdown files; `views` returns paths and summaries, not document contents.

When architecture documentation changes, validate it with:

```sh
bun archdoc.ts check
```

`check` validates document structure and navigation relationships. Confirm architectural claims against implementation and tests.

## Request Flow

1. A client reads the OAuth protected-resource and authorization-server metadata from the `/.well-known/` endpoints.
2. The client visits `GET /authorize`; the server resolves its configured client registration and validates that registration's redirect URI, resource, and PKCE parameters, then displays a password form.
3. `POST /authorize` checks the single configured owner password and redirects back with a short-lived authorization code.
4. `POST /token` authenticates the registered public or confidential client and exchanges its code and PKCE verifier for a one-hour client-bound bearer access token and refresh token. Refresh tokens rotate on use.
5. The client sends authenticated MCP requests to `/mcp`. The bearer token is checked before the request reaches the MCP transport.
6. MCP requests expose `read`, `write`, `edit`, `bash`, `apply_patch`, six LSP tools, `terminal_start`, `terminal_send`, `terminal_close`, `terminal_list` (when the PTY backend loads), and any tools from configured upstreams. Proxied calls bypass the tool-call recorder and shell lookup.

## HTTP Endpoints

- `GET /.well-known/oauth-protected-resource`: protected resource metadata.
- `GET /.well-known/oauth-authorization-server`: authorization server metadata.
- `GET /authorize`, `POST /authorize`: authorization UI and authorization-code issuance.
- `POST /token`: authorization-code or refresh-token exchange.
- `POST /mcp`, `GET /mcp`, `DELETE /mcp`: authenticated MCP Streamable HTTP session operations.
- `GET /`: redirects to `/console/` when `WEB_PASSWORD` enables the Web surface; otherwise unmounted.
- `/console/*`: optional Basic-authenticated Web Console SPA when `WEB_PASSWORD` is configured.
- `/api/v1/*`: read-only Observability JSON/SSE API. Local mode mounts it on loopback without another credential; remote mode mounts it when `OBSERVABILITY_TOKEN` and/or `WEB_PASSWORD` provides read authority.

## Configuration

Configuration files: `~/.mcp-shell/env`, in remote mode `~/.mcp-shell/oauth-clients.yaml`, and optional `~/.mcp-shell/upstreams.yaml` for upstream MCP servers (Streamable HTTP only; any unreachable upstream or tool-name collision fails startup; no name prefixes). On first start, the app creates templates and exits; replace placeholders before restarting. Existing process environment variables override values from `env`.

Required settings:

- `PUBLIC_BASE_URL`: externally reachable HTTPS base URL, without a trailing slash.
- `ADMIN_PASSWORD`: password required for each authorization.

Remote OAuth registrations:

- Add one entry per client to `~/.mcp-shell/oauth-clients.yaml`; public clients use PKCE without a secret, while confidential clients use an individual secret.
- Redirect rules belong to each client. Use exact callbacks by default and narrow `prefix` rules only when required.
- Existing single-client `OAUTH_CLIENT_*` and `OAUTH_REDIRECT_URI*` environment settings remain a deprecated fallback while the YAML file is absent. Start with those old settings to migrate unversioned token state, then move the registration to YAML and remove the old variables from both `env` and the process environment. The fallback continues until YAML exists. See `README.md#configure` for the format and migration procedure.

OAuth resource identity:

- `PUBLIC_BASE_URL` is the primary protected-resource identifier.
- `OAUTH_RESOURCE_ALIASES` is an optional comma-separated list of exact HTTPS identifiers that name the same protected MCP resource, for example when a trusted ingress or tunnel presents another canonical resource URL. Aliases are equivalent names, not independent authorization domains, and are enforced through authorization, token exchange/refresh, and bearer validation.
- The `resource` indicator is optional on authorization, exchange, and refresh requests; an absent indicator means `PUBLIC_BASE_URL`. Some clients (AWS Quick) send it only at token exchange, and the identifier may differ between the steps of one grant, so every accepted identifier must be configured even when the authorization request omits one.

Optional settings: `PORT` (defaults to `3000`), `OAUTH_RESOURCE_ALIASES`, `TOOL_LOG_DIR` (defaults to `~/.mcp-shell/tool-logs`), `TOOL_LOG_MAX_CALLS` (defaults to `10000`), `WEB_PASSWORD`, `OBSERVABILITY_TOKEN`, `TERMINAL_MAX_COUNT` (defaults to `8`; bounds running plus retained exited terminals), and `TERMINAL_IDLE_TIMEOUT` (seconds, defaults to `1800`; the per-terminal `idle_timeout` may raise it up to the larger of this value and 24 hours). `TOOL_LOG_MAX_CALLS` bounds complete retained tool-call history: compact metadata in `history.db` and the corresponding date-sharded gzip payload retire together by invocation start order. Latest completed Shell activity is persisted separately from that retention so API activity semantics survive history eviction and restart. `ActivityTracker` remains independently bounded for live/recent state, while retained history and latest durable Shell activity are queried from `ObservabilityStore`. `WEB_PASSWORD` enables `/console/*` and its fixed Basic Auth username is `activity`; the same credential is accepted by the read-only API. `OBSERVABILITY_TOKEN` enables remote Bearer API access without enabling the Console. Neither read credential authorizes `/mcp`. The server listens on `0.0.0.0` in remote mode and reports `${PUBLIC_BASE_URL}/mcp` as its MCP URL. A reverse proxy or equivalent public HTTPS ingress is expected when deployed remotely.

Command lookup uses a pinned PATH prefix. `~/.mcp-shell/bin` is always the first entry and is the user override layer; this repository's `bin/` directory is always second and is the repository default/guardrail layer. The remaining PATH follows afterward. The prefix is normalized again at child-process spawn boundaries so host-tool, LSP, or other environment rewriting cannot move those two entries behind another directory. User overrides intentionally take precedence over repository wrappers, so this mechanism is a customization and guardrail layer, not a security boundary against an authorized caller.

The repository command layer wraps `rg`, `find`, `fd`, and `grep` with a 200ms wall-clock search budget. Searches that exceed the budget are terminated and report `MCP_SEARCH_TIMEOUT`; output produced before termination remains visible. Narrow the search first. Never add the wrapper-only `--unsafe` argument on your own: broad disk scans wear the disk and shorten its life. For a broad or slow search, ask the user for permission, stating the path, the reason, and why a narrower search cannot answer the question, and add `--unsafe` (anywhere in the arguments; the wrapper removes it before invoking the real command) only after explicit agreement. `grep` and `rg` reading from a pipe skip the budget because they filter a stream rather than scan files.

## Development

Feature work uses a sibling git worktree named `../mcp-shell-<topic>` on branch `feat/<topic>`, so `master` stays clean. Remove the worktree after its branch is merged.

Install development dependencies with `npm install --include=dev`; this keeps the repository bootstrap independent of an inherited `NODE_ENV=production`. For development, run the server watcher and Vite together with:

```sh
npm run dev
```

`npm run dev` derives the Vite `/api/*` proxy target from the actual server listen address, so server `PORT` configuration remains the single development-port authority. Production uses compiled output from `npm run build`; direct execution uses `npm start`, while user-level systemd deployment uses the repository-owned template through `npm run service:install` and validates effective supervisor policy with `npm run service:check`. `npm run verify` is the canonical pre-commit/deployment verification gate and includes type checks, tests, Web dependency-boundary enforcement, production build, architecture validation, and whitespace validation. Project usage is documented in `README.md`.

## Current Boundaries

- Static OAuth client registrations share one owner password and full host authority; there are no user accounts, client-specific tool permissions, or dynamic client registration.
- OAuth behavior is a deliberately minimal implementation, not a general-purpose identity provider.
- Authorization grants the advertised `full` scope. Registered tools include arbitrary shell execution and file operations as the server process user; Shell roots are relative-path bases rather than filesystem sandboxes, and absolute paths remain accepted.
- LSP tools require compatible language servers and project LSP configuration. Rename applies returned workspace edits directly.
- Token state is shared through a local JSON file, not a database or distributed store. Multiple server instances are not coordinated.
- The Web Console and backend are one repository, one release, one origin, and one production deployment unit; there is no independent frontend service or SSR layer.
- The versioned Observability API is read-only and is a first-class interface for scripts, monitors, agents, and the Web Console. The first API or Web mutation requires an explicit security reassessment rather than inheriting the current read authority automatically.
- User-level systemd lifecycle policy has a repository-owned install/check path, but production build artifacts are still updated in place rather than switched atomically as a release unit.

- Upstream proxying is Streamable HTTP only and fixed at startup. Each upstream has one connection shared by all MCP sessions, so upstreams must be stateless or tolerate concurrent callers. Proxied calls are not recorded in tool history, and upstream tools carry full host authority.
- Interactive terminals are process-local, POSIX-only, and end on restart. Output readiness is inferred heuristically, delivered output is not re-readable, and terminals are not visible through the Observability API. The PTY backend is a prebuilt optional native addon; without it the terminal tools are not registered.
