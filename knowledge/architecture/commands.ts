import { Decision, Rejected, Scenario } from "../_meta.ts";
import { bounded_search, work_in_shell } from "../requirements/files.ts";
import { tools } from "../requirements/product.ts";
import { startup } from "./access.ts";
import { connection, execution, workspace } from "./map.ts";

export const search_order = new Decision({
  summary: "Give user-installed commands precedence over repository defaults, then search the remaining command path in its original order.",
  because: [tools], see: [startup],
  options: [
    new Rejected("Use only the service process's initial PATH", "A service may start without the user's ordinary command directories; child-specific environment settings may also change the path."),
    new Rejected("Put repository commands ahead of user commands", "Repository wrappers are useful defaults, not a restriction on which tools the owner can select."),
  ],
  text: [
    "Place ~/.mcp-shell/bin first and the installed repository bin directory second; remove their exact duplicate entries from the remaining PATH.",
    "Reapplying this order to a supported child's environment does not accumulate prefixes.",
    "One-shot bash and interactive terminals start in the selected Shell directory.",
    "Terminals additionally set TERM=dumb and PAGER=cat.",
  ],
  tests: [
    "test/command-path.test.ts::applyCommandPath pins user and repo bins before the existing PATH",
    "test/command-path.test.ts::applyCommandPath is idempotent",
  ],
});

export const repository_search = new Scenario({
  summary: "Bound file searches by default without cutting off an ordinary stream filter waiting for its producer.",
  involves: [execution, search_order], serves: [work_in_shell], see: [bounded_search],
  text: [
    "The repository's rg, grep, find and fd frontends share a wrapper.",
    "It skips its own directory when resolving the underlying command on PATH; a missing command or timeout utility yields status 127 and MCP_SEARCH_ERROR.",
    "File searches get 200 ms of wall time before TERM, then 50 ms before KILL if necessary.",
    "Output already written is retained.",
    "On status 124 the wrapper adds MCP_SEARCH_TIMEOUT; otherwise it forwards the exit status.",
    "Narrow the directory or pattern first.",
    "If a broad or slow scan is still necessary, state the path, the reason and why a narrower search cannot answer the question.",
    "Get the user's explicit permission before requesting an unbounded run; the wrapper consumes its own --unsafe argument rather than passing it to the search tool.",
    "A normal pipeline feeding grep or rg can wait for its producer without a file-search deadline.",
    "With ordinary one-shot shell stdin on /dev/null the default deadline applies; find and fd do not have a stream-filter exception.",
    "This search guardrail limits accidental host I/O.",
    "It neither authorizes access to files nor confines the trusted Shell.",
  ],
  tests: [
    "test/search-wrapper.test.ts::search wrapper strips --unsafe and bypasses the time budget",
    "test/search-wrapper.test.ts::grep and rg reading from a pipe bypass the time budget, other commands do not",
  ],
});

export const language_server_launch = new Scenario({
  summary: "Select a language server from Shell configuration but resolve and launch its command in the target workspace.",
  involves: [connection, workspace, execution, search_order], serves: [work_in_shell],
  text: [
    "A Shell can contain several projects.",
    "Read project-level language-server configuration relative to the Shell directory; choose the launch directory from the target file's detected workspace root.",
    "Merge the selected server's environment over the process environment; append the workspace's node_modules/.bin and the configured pi tool directories, then apply the shared command search order.",
    "For a bare executable name search that final PATH, resolving relative entries against the child cwd.",
    "An explicit relative path starts at that same cwd; an absolute command path does not use PATH.",
    "Unix requires an executable regular file; Windows considers its configured PATHEXT and built-in suffixes.",
    "An available selection carries the resolved executable, arguments, cwd and effective environment into launch.",
    "Do not repeat discovery against the service's own cwd or PATH.",
  ],
  tests: [
    "test/lsp-lifecycle.test.ts::LSP selection resolves executables from the effective launch environment",
    "test/command-path.test.ts::resolveExecutable follows the effective PATH order",
    "test/command-path.test.ts::resolveExecutable resolves explicit relative commands from the child cwd and requires executable permission",
    "test/command-path.test.ts::resolveExecutable honors PATHEXT on Windows",
  ],
});

export const language_server_request = new Scenario({
  summary: "Run a language request from protocol state, rather than guessing when a child is ready.",
  involves: [workspace, execution], see: [language_server_launch], serves: [work_in_shell],
  text: [
    "The stdio connection correlates replies and rejects pending work on child exit.",
    "The client initializes, checks the server's advertised optional capabilities and synchronizes the document before issuing its request.",
    "With diagnosticProvider use pull diagnostics.",
    "For push-only servers wait for matching current-document publication, including one arriving during didOpen; detect failure with a bounded wait, not a fixed readiness sleep.",
  ],
  tests: [
    "test/lsp-connection.test.ts::stdio LSP connection rejects pending work when the server exits",
    "test/lsp-client.test.ts::document request follows didOpen without a readiness timer",
    "test/lsp-client.test.ts::optional LSP feature fails from server capabilities before document sync",
    "test/lsp-client.test.ts::pull diagnostics uses diagnosticProvider and reuses previous result ids",
    "test/lsp-client.test.ts::push diagnostics handles publication racing with didOpen without pull probing",
    "test/lsp-client.test.ts::push diagnostics ignores stale versions after document change",
  ],
});
