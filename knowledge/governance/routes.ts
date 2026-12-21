import { BRIEFING_RULE, Command, Document, Guide, Page, Section, Situation } from "../_meta.ts";
import { migration } from "../architecture/map.ts";

export const working = new Situation({ summary: "Starting work in this checkout or finding a project contract." });
export const agents = new Page({ title: "mcp-shell", summary: "Read the checked map before repository work.", path: "AGENTS.md", when: working });
export const start = new Section({ summary: "Start here", of: agents, items: [new Command("bun knowledge/main.ts"), BRIEFING_RULE] });

const prose = (summary: string, path: string, unmigrated: number[] = []) =>
  new Document({ summary, path, when: working, because: migration, unmigrated });

export const operator_manual = prose("Installation, connection modes and day-to-day use", "README.md");
export const project_guide = prose("Engineering and operation details not yet migrated", "docs/project-operations.md");
export const design_views = prose("Architecture views and their navigation metadata", "docs/architecture", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
export const view_system = prose("How the existing architecture navigator governs its views", "ARCHITECTURE-DOCUMENTATION-SYSTEM.md");
export const commands = prose("Repository command wrappers and their operator-facing rules", "bin/README.md");
export const documents = new Guide({ title: "Detailed and not-yet-migrated documents", summary: "Find the legacy source for an operating or design question.", when: working });
export const routes = new Section({ summary: "Read by purpose", of: documents, items: [operator_manual, project_guide, design_views, view_system, commands] });
