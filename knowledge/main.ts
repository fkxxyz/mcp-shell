import { Project, main } from "./_meta.ts";

export const project = new Project({ name: "mcp-shell", budget: 2000, command: "bun knowledge/main.ts" });
await main(project);
