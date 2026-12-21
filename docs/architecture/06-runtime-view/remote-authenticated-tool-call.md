---
summary: "Describes remote-mode authorization, MCP session initialization, durable Shell bootstrap, tool invocation, logging, and shutdown flow."
viewpoint: dynamic
stakeholders:
  - architect
  - developer
  - operator
concerns:
  - correctness
  - security
  - operability
activities:
  - orient
  - change
  - diagnose
  - operate
  - assess
facets:
  domain:
    - access-and-transport
    - mcp-runtime
    - host-tools
    - observability
---

# Remote Authenticated Tool Call

This View describes the **remote-mode implementation**.

## Authorization

1. The client reads protected-resource and authorization-server metadata.
2. `GET /authorize` resolves the statically configured client ID, validates that client's redirect rules, PKCE S256 challenge, and resource, then renders the password form with its configured display name.
3. `POST /authorize` verifies the configured administrator password and issues a short-lived one-time authorization code.
4. `POST /token` authenticates the confidential client or accepts the registered public client authentication method, verifies that the authorization code belongs to the same client, and exchanges the code plus verifier for client-bound access and refresh tokens.
5. Access tokens expire after one hour. Refresh tokens rotate when used.

Authorization-code, access-token, and refresh-token state is persisted to `~/.mcp-shell/state.json` using an atomic rename sequence. Access and refresh tokens retain `clientId`; removing a registration causes its codes and tokens to be pruned at startup. Legacy unversioned state is migrated only when the old single-client ID is known.

## MCP Initialization

1. The client sends `POST /mcp` with a valid bearer token.
2. Bearer middleware validates the token, resource, expiry, and currently registered client, then derives a non-secret actor fingerprint for logging.
3. If the request has no session ID and is an MCP initialize request, `McpSessionManager` creates a `StreamableHTTPServerTransport` with a generated session ID.
4. A new `McpServer` is constructed and all tools are registered for that transport.
5. The initialized transport is stored in the process-local session map.

The session entry also retains its `McpServer`, so later tool requests can read the standard `clientInfo.name` from the SDK's initialized client version. That name is observational and is not an authorization claim.

A request with an unknown session ID, or a sessionless non-initialize POST, is rejected as a bad MCP request.

## Shell Bootstrap and Skills

Query `bun knowledge/main.ts show architecture.host_tools.bootstrap` for checkout bootstrap and lazy skill loading, and `architecture.lifetimes.reconnect_or_restart` for Shell identity across sessions.

## Tool Invocation

1. `/mcp` resolves the transport from the session ID.
2. The request binds its identity to this invocation; interpretation belongs to `architecture.recording.attribution`, not to individual tools.
3. The MCP SDK dispatches the selected registered tool.
4. A Shell-aware tool enters the shared invocation helper, which resolves its `shell_id` through `ShellStore`; unknown IDs fail without falling back to a process working directory.
5. `ToolCallRecorder` snapshots client identity once, registers valid Shell work with `ActivityService`, persists client-scoped usage membership, and publishes the running call to the bounded activity projection before executing the tool.
6. Relative operations use the resolved Shell `cwd`.
7. After execution, `ActivityService` synchronously persists the latest Shell completion time and membership, then removes running state. `create_shell` supplies its new Shell ID at this stage. The live projection advances before full history persistence.
8. `ObservabilityStore` attempts to persist the completed success/error record plus bounded preview and enforce complete-call retention; `ToolCallRecorder` then publishes the finished event, including whether full payload detail was retained.
9. The original tool result or original tool error is returned through the MCP transport.

Logging persistence or activity-publication failure is reported but does not convert a successful host action into a failed MCP tool result and does not replace the original tool error. Activity read/write failure latches a process-local degraded state and activity queries return `503 activity_unavailable`. Durable history metadata and payload retirement share one retention policy; completed Shell state and usage membership have independent lifetimes and write paths, while ActivityTracker remains bounded for live/recent state.

## Session End and Process Shutdown

MCP transport close removes the session from the map; for process shutdown and response draining, query `bun knowledge/main.ts show architecture.shutdown.drain`.

A process restart invalidates active MCP sessions because the transport map is not durable. Persisted Shells remain addressable through their existing IDs after restart. Persisted OAuth tokens remain valid while their client registration and resource remain accepted, and until expiry or refresh rotation invalidates them.
