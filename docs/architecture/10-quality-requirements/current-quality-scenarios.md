---
summary: "Defines observable security, correctness, operability, and maintainability scenarios for mcp-shell."
viewpoint: assurance
stakeholders:
  - architect
  - developer
  - operator
concerns:
  - security
  - correctness
  - operability
  - maintainability
activities:
  - orient
  - change
  - operate
  - assess
facets:
  domain:
    - whole-system
---

# Current Quality Scenarios

| Concern | Scenario | Required outcome |
|---|---|---|
| Security | An unauthenticated peer calls remote `/mcp`. | The request is rejected before MCP session handling. |
| Security | Local mode is selected. | The process listens only on loopback and does not expose a no-auth MCP listener on non-loopback interfaces. |
| Correctness | A sessionless non-initialize MCP POST arrives. | The request is rejected rather than creating an implicit session. |
| Correctness | An authorization code is replayed. | The replay is rejected after the code has been consumed. |
| Correctness | A refresh token is used successfully. | A new token pair is issued and the used refresh token cannot be used again. |
| Correctness | A remote OAuth flow uses a configured resource alias. | Authorization, code exchange, refresh, and bearer validation accept the alias while preserving exact resource binding. |
| Security | A remote OAuth flow or persisted token names an unconfigured resource identifier. | The identifier is rejected; removing an alias and restarting also prevents tokens bound to that alias from being accepted. |
| Correctness | Two Shells are created for the same directory. | They receive distinct increasing IDs and retain independent identities. |
| Correctness | A Shell-aware tool receives an unknown `shell_id`. | The call is rejected rather than falling back to another working directory. |
| Correctness | `create_shell` finds a root `AGENTS.md`. | Its contents are appended to the returned bootstrap instructions; a missing file is accepted. |
| Correctness | Nested or symlinked `SKILL.md` files are reachable from `~/.agents/skills`. | Discovery follows them recursively, terminates cycles, and lists valid skills by frontmatter name and description without injecting skill bodies. |
| Correctness | Multiple valid skills declare the same `name`. | Deterministic sorted depth-first traversal makes the last valid discovery the winner, emits a diagnostic for the replacement, and does not let an invalid later file replace a valid earlier skill. |
| Correctness | A skill is malformed, unreadable, or missing required metadata. | That skill is diagnosed and skipped without preventing discovery of other skills or Shell creation. |
| Correctness | `skill` is called after its `SKILL.md` changes. | The current filesystem is rescanned and the latest valid contents are returned using exact case-sensitive name matching. |
| Operability | mcp-shell restarts after a Shell was created. | The existing `shell_id` still resolves to the persisted Shell root without loading the complete Shell history. |
| Operability | The process receives SIGINT or SIGTERM while no tool is active. | New HTTP/session/tool admission stops immediately and shutdown proceeds without waiting out the three-second tool grace window. |
| Operability | The process receives SIGINT or SIGTERM while an external-process-backed tool is active. | The admitted tool has up to three seconds to finish normally; after that it is reported as interrupted by server shutdown, its managed process tree is converged, admitted responses drain, and shared stores close only afterward. |
| Operability | The repository-owned systemd user service is installed or updated. | Effective supervisor policy preserves main-process-first SIGTERM delivery, the application-owned tool grace window, and a finite whole-cgroup hard-stop bound; installation itself does not build, enable, start, or restart the service. |
| Operability | A repository-wrapped broad search exceeds its normal budget. | It is terminated near the configured wall-clock budget and explains how to narrow or explicitly bypass the guardrail. |
| Operability | A user has no public IP or server but has a supported local MCP client or trusted outbound tunnel. | No public mcp-shell listener or self-managed server is required. |
| Maintainability | Connection mode changes. | Changes remain localized to configuration, HTTP composition, listener selection, and tests; MCP session/tool implementations remain unchanged unless their own contracts change. |
| Maintainability | Skill discovery is used by both `create_shell` and `skill`. | One application-owned `SkillCatalog` is injected into both paths; tests can inject an isolated catalog rather than reading the operator's real skill tree. |
| Correctness | `read` targets a very large file or a single line larger than its output budget. | Returned text stays bounded to the declared line/byte budget without first loading the complete file into memory. |
| Correctness | `edit` receives text that differs only by Unicode quote, dash, or whitespace normalization. | The replacement is rejected; only newline normalization is allowed before exact matching. |
| Correctness | Structured mutation tools target the same file concurrently. | `write`, `edit`, `apply_patch`, and LSP rename serialize their in-process mutation critical sections while unrelated paths remain concurrent. |
| Correctness | An LSP command is available only through a pinned command directory, a server-specific PATH, an LSP supplemental path, or a workspace-relative command. | Server availability is derived from the same cwd and effective environment used to build the launch specification, and the spawned process uses that already-resolved executable without a second PATH lookup. |
| Correctness | An LSP server initializes or synchronizes a document at arbitrary speed. | Normal feature progress follows observable protocol/process state rather than fixed readiness sleeps: initialization waits for the `initialize` response, document synchronization preserves message order, and optional feature requests are gated by advertised server capabilities. |
| Correctness | Diagnostics are requested from either a pull-capable or push-only language server. | `diagnosticProvider` selects pull diagnostics with previous-result reuse; otherwise the client waits for a matching current-document `publishDiagnostics` event. A bounded deadline or abort reports diagnostics as unavailable instead of treating missing convergence as an empty diagnostic set. |
| Operability | `bash` times out, is aborted, or remains active past the application shutdown grace window. | The managed Bash process group, including surviving descendants after the group leader exits, is terminated and does not outlive the owning mcp-shell runtime. |
| Observability | Tool-log persistence fails after a successful host action. | The persistence error is visible on stderr while the tool result retains the host action's actual outcome. |
| Correctness | A retained completed call is older than ActivityTracker's bounded live/recent window. | Shell-history pagination and call detail still resolve it from ObservabilityStore until complete-call retention retires it. |
| Correctness | A Shell's latest complete call is evicted by `TOOL_LOG_MAX_CALLS` while its activity semantics are still queried. | Durable `shell_activity` remains independent of complete-call retention, so direct Shell activity and restart recovery do not become false merely because history was evicted. |
| Correctness | A Shell has a call running longer than five minutes, or a long call has just completed. | The Shell remains active for the entire run; after completion its active deadline is five minutes after `finished_at`, not `started_at`. |
| Correctness | A client queries activity exactly at the five-minute deadline. | The backend activity policy reports inactive at the exact deadline and all API/UI consumers follow that one policy. |
| Security | A remote monitor has only `OBSERVABILITY_TOKEN` or Web Basic credentials. | It can read `/api/v1/*` when that credential is configured but cannot authorize `/mcp`; with neither read credential the remote API is absent. |
| Operability | The Web Console is disabled but a remote observability token is configured. | `/api/v1/*` remains usable headlessly and no Web build is required solely for API operation. |
| Operability | `TOOL_LOG_MAX_CALLS` is configured far above the live Activity window. | Durable history uses indexed oldest-first retention and sharded payload files without retaining or enumerating the complete payload filename set at startup. |
| Operability | A pre-migration tool-log directory contains retained legacy gzip payloads plus append-only metadata. | Payload-backed calls are imported idempotently into durable history, malformed payloads are quarantined once with diagnostics, old metadata-only entries do not become dangling new history, and migration converges without retrying corrupt source data on every restart. |
| Reliability | Tool-history initialization fails because its storage is unavailable or invalid. | Host tools remain usable, that process does not rerun initialization/migration on every completion, and continuous persistence failure does not produce one repeated diagnostic per tool call; process restart is the retry boundary. |
| Performance | Deep retained history reaches a large indexed metadata set. | Steady-state completion uses indexed retention under WAL/NORMAL rather than per-call durable DELETE/FULL fsync; payload bytes remain asynchronous filesystem I/O. |
| Operability | An agent starts terminals and never closes them. | Each is stopped after its idle timeout, the count never exceeds `TERMINAL_MAX_COUNT`, and each transcript stays within its fixed bound; an expired terminal still returns its final output and an `idle_timeout` reason for five minutes. |
| Correctness | A terminal's program prints a prompt after variable delay, echoes long input in a mangled form, or prints prompt-like text in the middle of its output. | The default rule reports `ready` only when the transcript tail is a prompt-like line and the stream has been quiet; a located echo is excluded, and an unlocated echo requires an observed line break. Early or late output is delivered by the next call as `carried_over`. |
| Correctness | `terminal_send` input exceeds the tty line limit, names an unknown key, or carries an invalid `prompt` expression. | The call fails before any byte is written. |
| Operability | The process shuts down or restarts while terminals are running. | Their processes are hung up, then killed if they survive, together with their descendants in the process group; a restarted process lists none, and old IDs report `terminal_not_found`. |
| Security | A password is sent through `terminal_send`. | With `secret: true`, or after a password-like prompt, tool history records `[redacted]` for the input; output is recorded as for `bash`. |

## Verification

Use automated tests for configuration, authorization state, HTTP routes, MCP session behavior, durable Shell behavior, recursive/symlinked skill discovery and lazy loading, core host-tool contracts, file-mutation coordination, supervised process shutdown, interactive terminal transcript, completion, lifecycle, and limits (with a fake PTY, plus a small real-PTY set), repository-owned systemd template/install/check logic, command-path and executable-resolution rules, LSP launch-context resolution, LSP protocol readiness/capability/diagnostic convergence, search wrappers, durable tool-history retention/pagination/migration, and logging failure isolation. Deployment-mode verification must include listener-address inspection, not only route-level tests; an installed systemd service is verified against effective manager properties with `npm run service:check`.
