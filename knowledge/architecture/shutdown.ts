import { Debt, Decision, Rejected, Scenario } from "../_meta.ts";
import { finish_work } from "../requirements/shutdown.ts";
import { connection, engineering, execution, observability, upstream, workspace } from "./map.ts";

export const supervised_stop = new Decision({
  summary: "Give admitted work a chance to finish in the application and leave the final stop bound to the service manager.",
  because: [finish_work],
  options: [new Rejected("Signal the entire control group at the start of a normal stop", "Tool children would receive SIGTERM before the application could deliver work that would otherwise finish in time.")],
  text: [
    "The repository service unit uses KillMode=mixed: the main process receives SIGTERM first, and systemd can SIGKILL the cgroup after its 15-second outer bound.",
    "Type=simple reports that the process started, not that its listener is ready.",
    "Build before installing.",
    "The user unit under XDG_CONFIG_HOME/systemd/user (default ~/.config/systemd/user) pins the installing checkout's compiled dist/server/mcp-shell.js and the Node executable.",
    "Reinstall before moving that checkout.",
    "The unit needs neither a WorkingDirectory nor a network.target ordering dependency: artifacts are module-relative, tool directories come from Shell state, and listener binding does not require external network readiness.",
    "Installation verifies the rendered unit before replacing it and refuses to overwrite an unmanaged unit unless explicitly requested.",
    "The install command reloads the user manager but does not build, enable, start or restart the service.",
    "The service check verifies installed paths, manager reload state and effective shutdown settings, not readiness or restart policy.",
  ],
  tests: [
    "test/systemd-user-service.test.mjs::uses XDG_CONFIG_HOME for the user unit when configured",
    "test/systemd-user-service.test.mjs::installer leaves the existing unit untouched when systemd rejects the rendered unit",
    "test/systemd-user-service.test.mjs::installer refuses unmanaged units unless replacement is explicit",
    "test/systemd-user-service.test.mjs::check validates installed paths and effective systemd state without requiring service activity",
    "test/systemd-user-service.test.mjs::check ignores recommended restart policy when shutdown-critical properties are correct",
    "test/systemd-user-service.test.mjs::canonical template keeps deployment policy narrow",
  ],
});

export const drain = new Scenario({
  summary: "Close admission first, distinguish completion from interruption, then drain responses before releasing shared stores.",
  serves: [finish_work], involves: [connection, execution, upstream, workspace, observability, engineering, supervised_stop],
  text: [
    "Only the entry point handles SIGINT and SIGTERM; it starts listener and application close together.",
    "Application close synchronously refuses new HTTP requests, tool invocations and MCP initialization and closes activity and standalone MCP streams.",
    "An admitted invocation gets up to three seconds to finish naturally; with none active there is no invocation grace to wait out.",
    "After grace, mark only shutdown-cancellable invocations before closing their resources so a child's clean exit cannot masquerade as success.",
    "An in-process mutation is not forced into interruption by this deadline; waiting for it to settle is not a transaction or crash-recovery guarantee.",
    "After the invocation grace, close terminal admission and stop tracked children alongside the runtime's own LSP manager.",
    "Close upstream clients to release pending proxy waits, then drain invocations and admitted responses before closing MCP transports, flushing remote auth state and closing stores.",
    "The entry point closes idle keep-alives and waits for the listener too; crash or forced termination does not execute this orderly protocol.",
  ],
  tests: [
    "test/runtime-lifecycle.test.ts::drain gate rejects new leases after close and resolves when active work drains",
    "test/upstream-proxy.test.ts::closing upstreams unblocks an in-flight proxied call during shutdown",
    "test/lsp-lifecycle.test.ts::each application runtime owns and closes only its LSP manager",
    "test/shutdown-process.test.ts::SIGTERM interrupts overdue tools, rejects new work, and exits cleanly",
  ],
});

export const standalone_stop_deadline = new Debt({
  summary: "A standalone run has no final deadline if orderly shutdown stalls while live work keeps the process open.",
  concerns: [connection, supervised_stop],
  text: [
    "Invocation grace does not cap the later waits for admitted work and listener close.",
    "Revisit when direct runs need unattended recovery from a stuck stop; supervised stops already have a separate service-manager bound.",
    "Close when a controlled non-settling resource with a live handle produces a diagnostic and a bounded standalone failure exit, while normal drain and the external cgroup bound stay intact.",
  ],
});

export const split_child_process_supervision = new Debt({
  summary: "Tool children and language servers use separate OS process supervision policies that can drift.",
  concerns: [execution, connection],
  text: [
    "Bash, image conversion and terminals register with ProcessSupervisor, while StdioLspConnection owns OS cleanup separately.",
    "Keep the shutdown request and exit notification in LspClient; share only OS process ownership and cleanup, with platform limits stated explicitly.",
    "Close when both runtime paths use one documented OS stop policy per supported platform and synthetic tests confirm single ownership and that LSP attempts protocol shutdown before OS cleanup.",
  ],
});

export const children = new Scenario({
  summary: "Stop only resources the runtime owns, using each child's own graceful protocol before escalation.",
  serves: [finish_work], involves: [connection, execution, supervised_stop],
  text: [
    "A running terminal is not an active invocation; only its pending tool wait participates in invocation grace.",
    "The host supervisor uses a one-second grace per shutdown stop stage, first the registered graceful signal, then SIGKILL and a bounded final wait if still running.",
    "Tool children normally receive SIGTERM and PTYs SIGHUP; POSIX shutdown can still stop the tracked group after its leader exits, without promising to stop children outside it.",
    "The LSP manager is separate: an initialized client allows one second for protocol shutdown, sends exit only on success and then allows one second for natural exit before its bounded OS fallback.",
  ],
  tests: [
    "test/process-supervisor.test.ts::close stops every tracked process with its own graceful signal",
    "test/process-supervisor.test.ts::stop and close stay bounded when a process survives SIGKILL",
    "test/basic-local-tools.test.ts::bash timeout and supervisor shutdown terminate managed process groups",
    "test/basic-local-tools.test.ts::supervisor kills surviving process-group descendants after the leader exits on TERM",
    "test/read-image-supervision.test.ts::process supervisor shutdown terminates an active read_image child",
    "test/shutdown-process.test.ts::SIGTERM hangs up running terminals with their background jobs and interrupts a waiting terminal_send",
    "test/lsp-client.test.ts::stop performs LSP shutdown request before exit and grants natural-exit grace once",
    "test/lsp-client.test.ts::stop falls back to process close without exit when shutdown request fails",
  ],
});
