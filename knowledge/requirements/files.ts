import { Criterion, Story } from "../_meta.ts";
import { owner, tools } from "./product.ts";

export const work_in_shell = new Story({
  summary: "Use the same named working directory for a file change and the command that checks it.",
  of: tools, user: owner, want: "Read and change ordinary files relative to a Shell, then inspect the result there.", so_that: "A command sees the files just written without a second path convention.",
});
export const working_directory = new Criterion({
  summary: "Relative reads, writes, edits and one-shot commands use the directory named by the Shell ID.",
  of: work_in_shell, tests: ["test/shell.test.ts::MCP create_shell feeds shell_id into relative file operations"],
});
export const precise_edit = new Criterion({
  summary: "Replace only distinct, unambiguous original matches; if one replacement is invalid, apply none.",
  of: work_in_shell, tests: [
    "test/basic-local-tools.test.ts::edit is exact apart from line-ending normalization and preserves BOM/CRLF",
    "test/basic-local-tools.test.ts::edit rejects fuzzy, duplicate, overlapping, and no-op replacements",
  ],
});

export const bounded_search = new Criterion({
  summary: "A slow repository search stops with partial results and a diagnostic so the caller can narrow its scope before retrying.",
  of: work_in_shell, tests: ["test/search-wrapper.test.ts::search wrapper terminates commands that exceed the 200ms budget"],
});
