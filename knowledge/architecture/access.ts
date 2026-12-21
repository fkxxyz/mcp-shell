import { HttpClientRole } from "../types.ts";
import { Constraint, Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { access, host_work } from "../requirements/product.ts";
import { connection } from "./map.ts";

export const trusted_host = new Constraint({
  summary: "Admit only trusted clients to host tools because they operate as the service account, not as separately confined users.",
  because: [host_work],
});

export const profile = new Decision({
  summary: "Select the listener and MCP admission together at startup; a tunnel changes reachability, not the server mode.",
  because: [access, trusted_host],
  options: [
    new Rejected("Require public HTTPS infrastructure or OAuth for same-machine work", "A trusted client on the owner's computer needs neither a public address nor an authorization callback."),
    new Rejected("Choose listener and authentication independently", "It would permit unauthenticated host tools on all interfaces; a firewall is not the service's admission policy."),
    new Rejected("Create a tunnel-specific mode", "An external transport does not change MCP sessions, tools or the authority of an admitted client."),
  ],
  text: [
    "MODE=local selects 127.0.0.1, no built-in OAuth routes and no bearer check on /mcp.",
    "MODE=remote (also the default when unset or empty) selects 0.0.0.0, OAuth discovery and bearer-protected /mcp; public ingress owns HTTPS termination.",
    "The same MCP session manager and tools serve both modes.",
    "A trusted outbound tunnel can reach the loopback listener from the host without a public host address, inbound firewall opening or server certificate; the provider then owns remote admission.",
    "If other clients must also reach this service under its own OAuth policy, tunnel remote mode instead; the tunnel does not replace that policy.",
    "OAUTH_RESOURCE_ALIASES are explicit equivalent HTTPS identifiers for one protected resource, not separate permissions per ingress.",
    "Reconsider if personal-host trust no longer applies, or callers need per-user or per-ingress authority.",
  ],
  tests: [
    "test/config.test.ts::connection mode defaults to remote and maps to fixed listener hosts",
    "test/local-mode.test.ts::local mode binds loopback, omits OAuth routes, and serves /mcp without bearer auth",
    "test/local-mode.test.ts::remote mode keeps all-interface binding and bearer-protected /mcp",
    "test/config.test.ts::OAuth resource aliases are exact HTTPS identifiers and are deduplicated",
  ],
});

export const tool_client = new HttpClientRole({
  summary: "An external MCP client discovers registered tools and calls them on behalf of the trusted developer.",
  adapter: "src/mcp/routes.ts", uses: [connection, profile],
});

export const registrations = new Decision({
  summary: "The owner registers each remote client separately at startup, without creating separate users or tool permissions.",
  because: [access],
  options: [
    new Rejected("Share one registration across independent clients", "Their grants could not be retired separately."),
    new Rejected("Register clients dynamically or edit them in a management UI", "Infrequent personal-host changes do not justify a runtime enrolment protocol, privileged management session or mutable registry; clients must accept a preconfigured ID."),
    new Rejected("Assign each registration its own user or tools", "Registration identifies the client that owns a grant; the single owner still approves the same full host authority."),
  ],
  text: [
    "Before listening in remote mode, load the complete version-1 ~/.mcp-shell/oauth-clients.yaml apart from the server env file; use mode 0600.",
    "Validate the schema, unique IDs, credential types and per-client redirects.",
    "Use exact redirect URIs by default; select a path prefix explicitly only for a client that needs one.",
    "Both public and confidential clients use S256 PKCE and owner approval.",
    "A public ID identifies a registration, not an authenticated application; the public token method is none.",
    "A confidential client uses its own secret from the file, not an exported environment value.",
    "Discovery advertises only token authentication methods for the configured client types.",
    "The owner password and full scope are shared; codes, access tokens and refresh tokens belong to their individual registration, including exchange and refresh.",
    "Edits take effect only on restart; removing a registration then prunes its pending codes and persisted grants without retiring other clients.",
    "Only when the YAML file is absent can deprecated environment settings load a single client with a warning; the fallback persists across starts, and mixed sources are rejected.",
    "Unversioned token state needs that previous single-client ID for migration; an ambiguous owner is not guessed.",
    "Reassess if required clients need dynamic enrolment, edits become frequent, or owners or tool authorities must differ.",
  ],
  tests: [
    "test/oauth-clients.test.ts::loads public and confidential OAuth clients from a private YAML file",
    "test/oauth-clients.test.ts::legacy environment settings load one client until migration",
    "test/oauth-clients.test.ts::requires owner-only permissions and rejects mixed legacy/new configuration",
    "test/oauth-service.test.ts::removing a client revokes its stored codes and tokens",
    "test/state-store.test.ts::legacy tokens migrate to the configured single client without losing grants",
  ],
});

export const startup = new Scenario({
  summary: "Load the owner's startup configuration before opening the selected listener.",
  serves: [access], involves: [connection, profile, registrations],
  text: [
    "Read ~/.mcp-shell/env as literal key/value pairs.",
    "On first run create editable templates and stop rather than start an unconfigured service.",
    "If that file selects SHELL_ENV_FILE, import the sourced environment first; values explicitly set in the server file win.",
    "Unset values can still come from the effective process environment.",
    "A relative shell environment file is relative to the configuration directory, not the launch directory.",
    "Local mode does not load remote client registrations or initialize OAuth state.",
    "Remote mode needs an HTTPS origin PUBLIC_BASE_URL, ADMIN_PASSWORD and at least one registered client.",
    "Remote grants persist separately in state.json.",
    "Console and observability readers do not gain MCP execution authority.",
  ],
  tests: [
    "test/config.test.ts::loadConfig accepts local mode without remote OAuth configuration",
    "test/config.test.ts::loadConfig requires PUBLIC_BASE_URL to be an HTTPS origin",
    "test/config.test.ts::loadConfig reads remote OAuth registrations from the private YAML file",
    "test/config.test.ts::parseEnvFile parses simple dotenv values without shell evaluation",
    "test/config.test.ts::resolveConfiguredPath expands home and resolves relative paths from config dir",
  ],
});

export const numeric_limit_fallback = new Debt({
  summary: "Invalid explicit tool-history and terminal limits silently use the startup defaults.",
  concerns: [connection],
  text: [
    "TOOL_LOG_MAX_CALLS, TERMINAL_MAX_COUNT and TERMINAL_IDLE_TIMEOUT use the same positive-integer parser in src/config.ts.",
    "Unset or empty values select defaults intentionally; a nonempty value that does not convert to a positive integer takes the same path without a diagnostic.",
    "The configured retention, terminal count or idle timeout can therefore differ from what the owner expects without an explanation at startup.",
    "Revisit when operators need to detect a mistyped limit or when startup validation changes; announce stricter behavior before invalid settings start preventing deployment.",
    "Close when tests show that startup names and rejects invalid explicit values for all three settings while absent or empty values still default and valid limits are preserved.",
  ],
});
