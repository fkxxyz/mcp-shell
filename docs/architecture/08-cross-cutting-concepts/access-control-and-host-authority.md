---
summary: "Defines shared rules for authentication, network exposure, tool authority, and security interpretation."
viewpoint: static
stakeholders:
  - architect
  - developer
  - operator
concerns:
  - security
  - correctness
activities:
  - orient
  - change
  - operate
  - assess
facets:
  domain:
    - access-and-transport
    - host-tools
---

# Access Control and Host Authority

## Core Security Model

The meaningful protected asset is the process user's host authority, not merely MCP metadata. Any mechanism that admits a caller to destructive tools must therefore be evaluated similarly to remote shell access.

Remote OAuth supports statically configured client registrations, but all registrations authorize the same owner-controlled full host authority. A public client's ID is not proof of application identity; PKCE protects the authorization-code flow, while owner-password approval remains the user authorization step. Client removal invalidates its persisted grants after restart. Registrations do not create separate users or per-client tool permissions.

## Remote Rule

A network-reachable mcp-shell endpoint requires authentication before MCP requests reach session handling. The current implementation uses bearer tokens issued by its built-in OAuth flow.

The Web Console and versioned Observability API are read-only authority surfaces on the same listener. `/console/*` uses HTTP Basic authentication with `WEB_PASSWORD`. In remote mode `/api/v1/*` accepts the dedicated `OBSERVABILITY_TOKEN` Bearer credential and, when configured, the same Web Basic credential; the API is absent when neither read credential exists. Neither read credential is accepted by `/mcp`, and the browser does not receive an MCP bearer token.

The read-only property is part of the current API/Web authority contract, not an assumption that automatically extends to future features. The first mutation requires an explicit security reassessment covering same-origin/CSRF enforcement where applicable, destructive-action confirmation, audit semantics, idempotency requirements, and whether the current read credentials remain acceptable.

Application-local brute-force tracking is not part of this boundary. Public-edge rate limiting or abuse controls belong to the upstream ingress. HTTPS remains mandatory for public activity access because HTTP Basic credentials otherwise cross the network in replayable form.

## Local Rule

The local no-OAuth profile is safe only under a stronger placement invariant: the server binds exclusively to `127.0.0.1`. Connection mode encodes this pair atomically rather than exposing independent “bind anywhere” and “disable auth” switches that can form an unsafe combination.

The local `/api/v1/*` surface follows that same placement invariant and does not add another credential. This does not weaken the local boundary because the same loopback listener already exposes the more-powerful unauthenticated `/mcp` authority.

## Tunnel Rule

A tunnel changes reachability, not mcp-shell's connection-mode semantics. The common local-mode deployment carries MCP traffic through an authenticated provider-controlled path to the loopback service. A deployment that also needs mcp-shell OAuth for other callers may instead tunnel a remote-mode endpoint; bearer authentication then remains mandatory before MCP session handling.

The tunnel service's identity model does not change the authority of mcp-shell tools once a request is admitted.

## OAuth Resource Identity

In remote mode, `PUBLIC_BASE_URL` is the primary OAuth protected-resource identifier. `OAUTH_RESOURCE_ALIASES` may add exact HTTPS identifiers that name the same logical protected resource, for example when a trusted ingress or tunnel presents a different canonical resource URL.

Aliases are equivalent names for one mcp-shell authority, not separate authorization domains. A token bound to any configured alias is therefore accepted by this mcp-shell instance regardless of which network path delivered the request. Deployments that require ingress-specific audience isolation need a different authorization model.

The same accepted-resource set is enforced when validating authorization requests, exchanging authorization codes, refreshing tokens, and validating bearer access tokens. Unconfigured identifiers are rejected. The indicator is optional at every step: a request that omits it names `PUBLIC_BASE_URL`, and one grant may name different accepted identifiers as it moves from authorization to exchange to refresh, because all of them denote the same protected resource. Removing an alias from configuration and restarting the process prevents persisted codes, refresh tokens, and access tokens bound to that alias from being accepted on subsequent validation.

Resource aliases are configured explicitly rather than discovered from a tunnel provider. This keeps the trust decision operator-owned and avoids provider-specific coupling. Discovery metadata continues to advertise `PUBLIC_BASE_URL`; an intermediary may rewrite that resource identifier to a configured alias.

## Tool Annotations

MCP `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` describe tool behavior to clients. They are not enforcement controls against an authorized request.

## Command Wrappers

Pinned wrappers are resource/ergonomic guardrails. Because user overrides intentionally take precedence and authorized callers can invoke shell commands directly, command wrappers must not be treated as a security sandbox.

## Interactive Terminals

`terminal_start` runs an arbitrary command with the same authority as `bash`; no new authority is introduced. A terminal's owning Shell is a consistency guard, not an authorization boundary: any caller admitted to `/mcp` can address any Shell. Terminals are visible only through the MCP tools; the read-only Web and API credentials cannot see or reach them.

Terminal inputs are recorded in tool history. A call marked `secret`, or sent while the transcript tail shows a password prompt, is recorded with its input redacted; output is not scrubbed. Agents are directed to SSH keys instead of typed passwords.

## Skill Instruction Trust

`~/.agents/skills` is an instruction source, not a filesystem confinement boundary. Skill discovery deliberately follows symlinks, including targets outside that directory, so any reachable valid `SKILL.md` is trusted as agent guidance. Operators must control the skill tree and its symlink targets accordingly. Cycle detection and physical-file deduplication protect traversal correctness, not instruction trust.

## Secrets and Logs

OAuth client secrets, administrator password, access tokens, refresh tokens, Web password, Observability token, and tool logs can expose significant authority or sensitive host content. OAuth client registrations live in `~/.mcp-shell/oauth-clients.yaml`, which must be owner-readable only; secrets are not copied into the process environment. These materials belong in owner-controlled local storage and must not be committed to the repository.

The Web password and Observability token are independent from the MCP OAuth client secret and owner authorization password. API responses and the SPA HTML shell are not cacheable; content-hashed static assets may be cached immutably. Cross-origin API access is not enabled, and untrusted tool content is rendered as text rather than executable markup.
