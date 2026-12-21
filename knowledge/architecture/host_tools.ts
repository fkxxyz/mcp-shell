import { Debt, Decision, Rejected, Scenario, Term } from "../_meta.ts";
import { work_in_shell } from "../requirements/files.ts";
import { maintain, tools } from "../requirements/product.ts";
import { execution, workspace } from "./map.ts";
import { supervised_stop } from "./shutdown.ts";

export const host_authority = new Term({
  summary: "Host authority is the operating-system access of the account running the service, shared by its filesystem operations and child processes.",
});

export const local_contract = new Decision({
  summary: "Own the local read, write, edit and bash contracts instead of inheriting a coding-agent runtime.",
  because: [work_in_shell, maintain], see: [host_authority],
  options: [
    new Rejected("Use a full coding-agent dependency or import its internals", "Agent, model and UI changes affect upgrades without serving these four operations; internal modules are not stable public exports."),
    new Rejected("Vendor its implementation or keep two interchangeable backends", "An upstream fork or a second implementation multiplies the contract and tests without a second host backend to serve."),
    new Rejected("Treat the Shell directory as a filesystem sandbox", "It defines relative-path context; containment would change the trusted-host product, not its implementation."),
  ],
  text: [
    "Node supplies ordinary filesystem and child-process primitives; edit and apply_patch share a maintained diff library for diagnostics, not a shared matching contract.",
    "MCP tool annotations describe intent to the client; they do not enforce operating-system permissions.",
    "Fuzzy matching, agent-session environment projection, output spill files and agent rendering are not compatibility requirements.",
    "Reassess if the service needs interchangeable host implementations or cross-process coordination.",
  ],
});

export const invocation = new Scenario({
  summary: "Resolve the caller's Shell once and return bounded text, a change receipt or a command result.",
  involves: [workspace, execution, local_contract, supervised_stop], serves: [work_in_shell],
  text: [
    "Start in the resolved Shell directory; absolute paths keep their meaning, ~ and ~/ expand to the service user's home, and ordinary OS path and symlink semantics apply.",
    "Read streams text with one-based offset and positive limit up to 2000 lines or 50 KiB; it reports how to continue, or explains when the very first selected line is too large.",
    "Use read_image for images; write creates parents and overwrites the target, reporting encoded UTF-8 bytes rather than character count.",
    "The MCP success result carries the same content in its structured result, with a patch for edit and no additional details for write.",
    "Edit compares every nonempty oldText against the same original after CRLF/CR normalization, excluding any BOM; neither punctuation nor whitespace is approximated.",
    "An ambiguous, overlapping or missing match leaves the file unchanged; on success restore the BOM and use CRLF for a file with CRLF, otherwise LF.",
    "Bash uses the Shell's cwd and configured command path; on Unix the required executable is /bin/bash, not an automatically substituted shell.",
    "A leading cd into the Shell cwd or below it is refused before spawning; this redundancy check is not confinement.",
    "Output combines chunks from stdout and stderr as observed, not in a guaranteed inter-descriptor write order; return the last 2000 lines or 50 KiB, with no implicit complete-output file.",
    "Nonzero exit, abort or timeout is an error, not empty success; timeout or cancellation asks the supervisor to stop the managed group.",
  ],
  tests: [
    "test/basic-local-tools.test.ts::read streams bounded text and supports continuation offsets",
    "test/basic-local-tools.test.ts::read rejects images and does not buffer an oversized single line",
    "test/basic-local-tools.test.ts::write creates parents and reports UTF-8 byte count",
    "test/basic-local-tools.test.ts::bash uses pinned PATH, reports failures, and truncates large output",
    "test/redundant-cd.test.ts::bash rejects a redundant cd without running the command",
    "test/redundant-cd.test.ts::redundantCdTarget compares symlinked aliases by real path",
  ],
});

export const structured_writes = new Scenario({
  summary: "Serialize coordinated writers to the same target without blocking unrelated files.",
  involves: [execution, workspace, local_contract], serves: [work_in_shell],
  text: [
    "Write, edit, apply_patch and LSP rename share one process-local coordinator; existing files use real paths and new files resolve through their nearest existing ancestor.",
    "Multi-path operations reserve the deduplicated key set in a common order; this neither locks out an external editor or Bash nor promises filesystem transactions.",
  ],
  tests: [
    "test/host-coordination.test.ts::same-file mutations serialize while unrelated files stay concurrent",
    "test/host-coordination.test.ts::nonexistent targets through a directory symlink share the same mutation key",
    "test/host-coordination.test.ts::multi-path acquisition is order-independent and does not deadlock",
  ],
});

export const bootstrap = new Scenario({
  summary: "Open the checkout with its current guidance, then load one advertised skill when needed.",
  involves: [workspace], serves: [tools],
  text: [
    "create_shell validates an accessible absolute directory before allocating its ID.",
    "The bootstrap includes each available guidance file, global ~/.agents/AGENTS.md before the project-root AGENTS.md; a missing file is normal.",
    "Bootstrap and exact-name loading share one catalog; the bootstrap response contains only skill names and descriptions, sorted by name.",
    "Neither guidance nor skill contents enter the Shell database.",
    "SkillCatalog scans ~/.agents/skills then the selected checkout's .agents/skills.",
    "Within each source it visits names in JavaScript string order depth first, follows symlinks even outside the root, and tracks real directories and files to avoid cycles and duplicate visits.",
    "Valid SKILL.md frontmatter has nonblank string name and description.",
    "Skip invalid entries with a diagnostic; the last valid discovery of a name wins with a shadowing diagnostic, so project skills override global ones.",
    "skill rescans for an exact case-sensitive name, limited to global skills if no shell_id is supplied.",
    "It returns the current full file and the real path of the directory containing its discovered entry, not the parent of a symlinked file's target.",
    "A previously advertised skill can change or disappear.",
  ],
  tests: [
    "test/shell.test.ts::createShell rejects invalid roots before allocating a shell",
    "test/shell.test.ts::createShell returns concise bootstrap instructions without AGENTS.md",
    "test/shell.test.ts::createShell returns global AGENTS.md before project AGENTS.md",
    "test/shell.test.ts::createShell lists skill summaries without loading skill instructions into bootstrap",
    "test/skills.test.ts::SkillCatalog recursively discovers valid skills and deterministically lets the last valid duplicate win",
    "test/skills.test.ts::SkillCatalog follows directory and SKILL.md symlinks, preserves the logical skill directory, and terminates cycles",
    "test/skills.test.ts::SkillCatalog rescans on each load and uses exact case-sensitive names",
    "test/skills.test.ts::SkillCatalog combines global and project skills with project precedence and no cross-project leakage",
    "test/skills.test.ts::MCP skill supports project-specific shell_id and legacy global-only loading",
  ],
});

export const skill_catalog_body_reads = new Debt({
  summary: "Listing skill summaries or resolving one name reads the full files of unrelated skill candidates.",
  concerns: [workspace],
  text: [
    "SkillCatalog uses one scan for summaries and exact-name loads; it reads each candidate it parses in full before metadata projection or winner selection.",
    "I/O scales with total candidate size even on a name miss; measure representative scan latency before adding parsing complexity.",
    "Retire this debt if measured cost is negligible or metadata discovery and winner-only full reads preserve the existing traversal, precedence and diagnostics.",
  ],
});
