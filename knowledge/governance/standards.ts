import { DirectoryFileLimit, EveryFileIsDocument, EveryPathHasPart, EveryTestIsReferenced, FileLineLimit, GovernanceKind, Placement, Standard } from "../_meta.ts";
import { engineering, migration } from "../architecture/map.ts";
import { maintain } from "../requirements/product.ts";

export const ownership = new EveryPathHasPart({ summary: "Each tracked path has an owner in the map." });
export const documents = new EveryFileIsDocument({ summary: "Give every Markdown file an explicit purpose and reader." });
export const server_tests = new EveryTestIsReferenced({ summary: "Report server and service tests without a linked claim.", glob: "test/*.test.*", unmigrated: ["test"] });
export const browser_tests = new EveryTestIsReferenced({ summary: "Report browser tests without a linked claim.", glob: "web/**/*.test.*", unmigrated: ["web"] });
export const file_size = new FileLineLimit({ summary: "Keep project-specific objects readable at their scope.", globs: ["knowledge/**/*.ts"], exclude: ["knowledge/_meta.ts"] });
export const flat_dirs = new DirectoryFileLimit({ summary: "Surface pressure in large flat directories before restructuring them.", max_files: null });

export const placement = new Placement({
  summary: "Keep maintained project knowledge outside the runtime.", path: "knowledge",
  rule: "Place observable needs in requirements/, source ownership and boundaries in architecture/, and repository checks and documentation routes in governance/.",
  text: "Define each external HTTP client role beside its interface contract, with the serving request adapter and the source module that owns it.",
  because: [engineering],
});
export const process = new Standard({
  summary: "Use the repository's verification gate before committing or deploying.",
  rule: "Run npm run verify; the checked knowledge map complements the existing type, test, Web boundary, build and architecture checks.",
  kind: GovernanceKind.WORKFLOW, because: [maintain],
});
export const upkeep = new Standard({
  summary: "Change the checked objects with the source they describe.",
  rule: "Render the entry page with bun knowledge/main.ts render; keep the unmodified shared _meta.ts runner separate from project-specific objects.",
  kind: GovernanceKind.KNOWLEDGE, because: [engineering],
});
export const transition = new Standard({
  summary: "Retire the legacy architecture navigator when its last unique contract and verification responsibility has moved.",
  rule: "Use the checked objects as the destination; retain legacy routes only while they carry unmigrated knowledge.",
  kind: GovernanceKind.KNOWLEDGE, because: [migration],
});
