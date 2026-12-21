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
| Operability | A user has no public IP or server but has a supported local MCP client or trusted outbound tunnel. | No public mcp-shell listener or self-managed server is required. |
| Maintainability | Connection mode changes. | Changes remain localized to configuration, HTTP composition, listener selection, and tests; MCP session/tool implementations remain unchanged unless their own contracts change. |
| Security | A remote monitor has only `OBSERVABILITY_TOKEN` or Web Basic credentials. | It can read `/api/v1/*` when that credential is configured but cannot authorize `/mcp`; with neither read credential the remote API is absent. |
| Operability | The Web Console is disabled but a remote observability token is configured. | `/api/v1/*` remains usable headlessly and no Web build is required solely for API operation. |
| Operability | An agent starts terminals and never closes them. | Each is stopped after its idle timeout, the count never exceeds `TERMINAL_MAX_COUNT`, and each transcript stays within its fixed bound; an expired terminal still returns its final output and an `idle_timeout` reason for five minutes. |
| Correctness | A terminal's program prints a prompt after variable delay, echoes long input in a mangled form, or prints prompt-like text in the middle of its output. | The default rule reports `ready` only when the transcript tail is a prompt-like line and the stream has been quiet; a located echo is excluded, and an unlocated echo requires an observed line break. Early or late output is delivered by the next call as `carried_over`. |
| Correctness | `terminal_send` input exceeds the tty line limit, names an unknown key, or carries an invalid `prompt` expression. | The call fails before any byte is written. |
| Operability | The process shuts down or restarts while terminals are running. | Their processes are hung up, then killed if they survive, together with their descendants in the process group; a restarted process lists none, and old IDs report `terminal_not_found`. |
| Security | A password is sent through `terminal_send`. | With `secret: true`, or after a password-like prompt, tool history records `[redacted]` for the input; output is recorded as for `bash`. |

## Verification

Use automated tests for configuration, authorization state, HTTP routes, MCP session behavior, supervised process shutdown, interactive terminal transcript, completion, lifecycle, and limits (with a fake PTY, plus a small real-PTY set), repository-owned systemd template/install/check logic, and command-path and executable-resolution rules. Deployment-mode verification must include listener-address inspection, not only route-level tests; an installed systemd service is verified against effective manager properties with `npm run service:check`.

For orderly shutdown guarantees, query `bun knowledge/main.ts show architecture.shutdown.drain`.

For language-server launch and request behavior, query `bun knowledge/main.ts show architecture.commands.language_server_request`.
