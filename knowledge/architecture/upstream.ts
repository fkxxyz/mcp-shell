import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { use_tools } from "../requirements/upstreams.ts";
import { connection, upstream } from "./map.ts";

export const catalogue = new Decision({
  summary: "Discover trusted Streamable HTTP tools at startup and share that fixed catalogue across downstream sessions.",
  because: [use_tools],
  options: [
    new Rejected("Prefix names or omit unavailable upstreams", "Clients would see renamed or silently missing tools; startup instead requires a complete, unambiguous catalogue."),
    new Rejected("Start a client per downstream session", "Each would repeat the handshake; configured services must tolerate shared concurrent callers."),
    new Rejected("Replace the SDK tool registry to publish raw schemas", "Converting at discovery keeps built-in registration on the public SDK API; reconsider when raw schema registration is supported."),
    new Rejected("Launch stdio upstreams", "That would add child process and environment ownership to the proxy."),
  ],
  text: [
    "The operator owns the optional version-1 upstreams.yaml.",
    "Configure only trusted, unauthenticated HTTP(S) MCP endpoints: the proxy does not delegate the user's identity or constrain what an upstream can do.",
    "Use owner-only file permissions.",
    "Per-entry names must be unique, with no URL user information or reference back to the service itself.",
    "One configured timeout (default 60 seconds) applies separately to the handshake, each page of tool discovery and each call, not as one end-to-end startup deadline.",
    "Fetch all pages for every configured service before accepting clients.",
    "Built-in adapters define their public tool names, while the proxy preserves the names advertised by each upstream.",
    "The MCP server registers both sources in the same public SDK registry, which checks names during registration.",
    "The registry advertises proxied descriptions, annotations and converted object input schemas.",
    "Conversion is pre-validation, not an exact JSON Schema round-trip.",
    "The upstream still validates its arguments.",
    "Output schemas are not advertised; structured results are forwarded.",
    "A reconnect does not refresh this catalogue; adoption of changed upstream tools requires a restart.",
  ],
  tests: [
    "test/upstream-proxy.test.ts::downstream sessions share one upstream handshake and discovery",
    "test/upstream-config.test.ts::rejects an upstream file readable by other users",
  ],
});

export const call = new Scenario({
  summary: "Admit a proxied invocation, return its bounded result and reconnect for a subsequent call rather than replaying work.",
  serves: [use_tools], involves: [upstream, connection, catalogue],
  text: [
    "Use the same shutdown admission gate as built-in tools.",
    "No Shell lookup or built-in activity/history recording is performed; diagnose an upstream call with the process and upstream logs.",
    "Pass arguments and caller cancellation to the shared client.",
    "Preserve tool error results.",
    "Text blocks share a 50 KiB UTF-8 payload budget plus a truncation notice; nontext and structured results are not covered by that budget.",
    "Neither an upstream tool error result nor an SDK request timeout itself discards the client.",
    "On a classified disconnect discard that client; a later call can initialize a replacement.",
    "The proxy never resubmits the uncertain call because its upstream side effects may already have happened.",
    "Orderly shutdown rejects new calls and closes established upstream clients after invocation grace, releasing pending waits.",
    "A caller's timeout, cancellation or loss of response does not prove remote work was undone.",
  ],
  tests: [
    "test/upstream-proxy.test.ts::oversized upstream text is truncated with a notice",
    "test/upstream-proxy.test.ts::upstream tool errors pass through as isError results",
    "test/upstream-proxy.test.ts::a slow upstream call times out without retrying",
    "test/upstream-proxy.test.ts::reconnects on the next call after the upstream restarts, without replaying the failed call",
    "test/upstream-proxy.test.ts::proxied calls are refused once the server stops accepting invocations",
    "test/upstream-proxy.test.ts::closing upstreams unblocks an in-flight proxied call during shutdown",
  ],
});

export const transport_failure_classification = new Debt({
  summary: "An untyped upstream SDK error is reported as a disconnect even without evidence that the connection was lost.",
  concerns: [upstream],
  text: [
    "The proxy treats any Error other than McpError from the established client's call as a transport failure, while only ConnectionClosed qualifies among McpError codes.",
    "An ordinary non-transport Error therefore reports the upstream as unavailable and discards an otherwise usable shared client, forcing the next independent call to reconnect.",
    "An in-process fake reproduced the unnecessary reconnect, but its frequency in normal use is unknown.",
    "Prioritize repair if a misclassification obscures diagnosis or causes unnecessary reconnects.",
    "Close when a non-transport rejection keeps the client and remains distinguishable from connection loss, while a confirmed disconnect reconnects on the next independent call without replaying the failed call.",
  ],
});
