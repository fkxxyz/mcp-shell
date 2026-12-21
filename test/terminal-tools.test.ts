import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { LocalAppConfig } from "../src/config.js";
import { createApp } from "../src/http/app.js";
import { ProcessSupervisor } from "../src/host/process-supervisor.js";
import { TerminalManager } from "../src/terminal/terminal-manager.js";
import { createFakeBackend, type FakePty } from "./fake-pty.js";
import { waitUntil } from "./helpers.js";

const TERMINAL_TOOLS = ["terminal_start", "terminal_send", "terminal_close", "terminal_list"];

type Fixture = { transport: StreamableHTTPClientTransport; client: Client; baseUrl: string; shellId: number; ptys: FakePty[]; project: string };

async function startFixture(t: TestContext, options: { backend?: boolean } = {}): Promise<Fixture> {
  const dir = await mkdtemp(join(tmpdir(), "mcp-terminal-tools-"));
  const project = join(dir, "project");
  await mkdir(project);
  const config: LocalAppConfig = {
    mode: "local",
    port: 0,
    commandPath: { userBinDir: join(dir, "user-bin"), repoBinDir: join(dir, "repo-bin") },
    upstreams: { timeoutMs: 60_000, upstreams: [] },
    terminal: { maxCount: 8, idleTimeoutSeconds: 1_800 },
    toolLogs: { dir: join(dir, "tool-logs"), maxCalls: 100 },
    paths: {
      configDir: dir, envFile: join(dir, "env"), shellEnvFile: null,
      stateFile: join(dir, "state.json"), shellsDbFile: join(dir, "shells.db"),
      userBinDir: join(dir, "user-bin"), repoBinDir: join(dir, "repo-bin"),
    },
  };
  const { backend, ptys } = createFakeBackend();
  const terminals = new TerminalManager({
    backend: options.backend === false ? undefined : backend,
    processes: new ProcessSupervisor(),
    commandPath: config.commandPath,
    maxCount: 8,
    idleTimeoutSeconds: 1_800,
  });
  const runtime = await createApp(config, { terminals });
  const server = await new Promise<Server>((resolve) => {
    const listener = runtime.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = new Client({ name: "terminal-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`));
  await client.connect(transport);
  t.after(async () => {
    await client.close().catch(() => {});
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await runtime.close();
    await rm(dir, { recursive: true, force: true });
  });

  const created = await client.callTool({ name: "create_shell", arguments: { cwd: project } });
  const shellId = Number((created.structuredContent as { shell_id?: unknown }).shell_id);
  return { transport, client, baseUrl, shellId, ptys, project };
}

type ToolResult = { isError?: boolean; content: Array<{ text: string }>; structuredContent?: { content: Array<{ text: string }>; details: Record<string, any> } };

/**
 * Calls a tool. With `emit`, feeds the fake PTY once the call has written to it; the wait is subscribed
 * synchronously with the spawn or write, so no further delay is needed.
 */
async function call(fixture: Fixture, name: string, args: Record<string, unknown>, emit?: string): Promise<ToolResult> {
  const pty = fixture.ptys.at(-1);
  const writesBefore = pty?.writes.length ?? 0;
  const pending = fixture.client.callTool({ name, arguments: { shell_id: fixture.shellId, ...args } });
  if (emit !== undefined) {
    await waitUntil(() => (pty!.writes.length > writesBefore ? true : undefined), 3_000);
    pty!.emit(emit);
  }
  return await pending as ToolResult;
}

async function startedTerminal(fixture: Fixture, command = "gdb", banner = "(gdb) ") {
  const spawned = fixture.ptys.length;
  const pending = fixture.client.callTool({
    name: "terminal_start",
    arguments: { shell_id: fixture.shellId, command, quiet_ms: 0, timeout: 5 },
  });
  await waitUntil(() => (fixture.ptys.length > spawned ? true : undefined), 3_000);
  fixture.ptys.at(-1)!.emit(banner);
  const result = await pending as ToolResult;
  return { result, id: result.structuredContent!.details.terminal_id as string };
}

async function recordedCalls(fixture: Fixture, tool: string): Promise<Array<{ input: any }>> {
  const list = await (await fetch(`${fixture.baseUrl}/api/v1/shells/${fixture.shellId}/calls`)).json() as { items: Array<{ id: string; tool: string }> };
  const details = [];
  for (const item of list.items.filter((entry) => entry.tool === tool)) {
    details.push(await (await fetch(`${fixture.baseUrl}/api/v1/tool-calls/${item.id}`)).json());
  }
  return details;
}

test("the four terminal tools are registered when the PTY backend loads", async (t) => {
  const { client } = await startFixture(t);
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  for (const name of [...TERMINAL_TOOLS, "bash"]) assert.ok(names.includes(name), name);
});

test("terminal tools are not registered when the PTY backend is unavailable", async (t) => {
  const { client } = await startFixture(t, { backend: false });
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  for (const name of TERMINAL_TOOLS) assert.ok(!names.includes(name), name);
  assert.ok(names.includes("bash"));
});

test("start, send, list, and close follow the documented result shape", async (t) => {
  const fixture = await startFixture(t);
  const { result, id } = await startedTerminal(fixture, "gdb -q", "GNU gdb\n(gdb) ");
  assert.match(id, /^t_[a-z0-9]{6}$/);
  assert.equal(result.content[0].text, "GNU gdb\n(gdb) ");
  assert.equal(result.structuredContent!.details.status, "ready");
  assert.equal(result.structuredContent!.details.carried_over, false);
  assert.equal(result.structuredContent!.details.truncated, false);
  assert.match(result.structuredContent!.details.idle_deadline, /^\d{4}-\d\d-\d\dT/);
  assert.equal(fixture.ptys[0].options.cwd, fixture.project);

  const sent = await call(fixture, "terminal_send", { terminal_id: id, input: "print 1", quiet_ms: 0, timeout: 5 }, "print 1\r\n$1 = 1\r\n(gdb) ");
  assert.equal(sent.content[0].text, "print 1\n$1 = 1\n(gdb) ");
  assert.equal(sent.structuredContent!.details.status, "ready");

  const list = await call(fixture, "terminal_list", {});
  assert.equal(list.structuredContent!.details.terminals.length, 1);
  assert.equal(list.structuredContent!.details.terminals[0].terminal_id, id);
  assert.equal(list.structuredContent!.details.terminals[0].status, "running");

  const closed = await call(fixture, "terminal_close", { terminal_id: id });
  assert.equal(closed.structuredContent!.details.status, "exited");
  assert.equal(closed.structuredContent!.details.end_reason, "closed");
  assert.equal(closed.structuredContent!.details.terminal_id, id);
  assert.deepEqual(fixture.ptys[0].kills, ["SIGHUP"]);
});

test("reinitializing MCP retains the Shell and its running terminal", async (t) => {
  const first = await startFixture(t);
  const { id } = await startedTerminal(first);
  const oldSession = first.transport.sessionId;
  assert.ok(oldSession);
  await first.transport.terminateSession();
  await first.client.close();

  const client = new Client({ name: "terminal-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${first.baseUrl}/mcp`));
  try {
    await client.connect(transport);
    assert.ok(transport.sessionId);
    assert.notEqual(transport.sessionId, oldSession);
    const reconnected = { ...first, client, transport };
    const list = await call(reconnected, "terminal_list", {});
    assert.equal(list.structuredContent!.details.terminals.length, 1);
    assert.equal(list.structuredContent!.details.terminals[0].terminal_id, id);
    assert.equal(list.structuredContent!.details.terminals[0].status, "running");
    const closed = await call(reconnected, "terminal_close", { terminal_id: id });
    assert.equal(closed.structuredContent!.details.end_reason, "closed");
    assert.equal(first.ptys.length, 1);
  } finally {
    await client.close();
  }
});

test("errors carry the documented names and ownership is per Shell", async (t) => {
  const fixture = await startFixture(t);
  const { id } = await startedTerminal(fixture);

  const unknown = await call(fixture, "terminal_send", { terminal_id: "t_nope00" });
  assert.equal(unknown.isError, true);
  assert.match(unknown.content[0].text, /terminal_not_found.*restart/);

  const other = await fixture.client.callTool({ name: "create_shell", arguments: { cwd: fixture.project } });
  const otherShell = Number((other.structuredContent as { shell_id: number }).shell_id);
  const foreign = await fixture.client.callTool({ name: "terminal_send", arguments: { shell_id: otherShell, terminal_id: id } }) as ToolResult;
  assert.equal(foreign.isError, true);
  assert.match(foreign.content[0].text, /terminal_not_found/);

  const tooLong = await call(fixture, "terminal_send", { terminal_id: id, input: "x".repeat(4_001) });
  assert.equal(tooLong.isError, true);
  assert.match(tooLong.content[0].text, /invalid_argument/);
  assert.deepEqual(fixture.ptys[0].writes, []);

  await call(fixture, "terminal_close", { terminal_id: id });
});

test("secret calls and password prompts are recorded as [redacted] while the real input is written", async (t) => {
  const fixture = await startFixture(t);
  const { id } = await startedTerminal(fixture, "ssh host", "host's password: ");

  await call(fixture, "terminal_send", { terminal_id: id, input: "hunter2", quiet_ms: 0, timeout: 5 }, "\r\nWelcome\r\n$ ");
  await call(fixture, "terminal_send", { terminal_id: id, input: "explicit-secret", secret: true, quiet_ms: 0, timeout: 5 }, "\r\n$ ");
  await call(fixture, "terminal_send", { terminal_id: id, input: "echo plain", keys: ["Tab"], quiet_ms: 0, timeout: 5 }, "echo plain\r\nplain\r\n$ ");

  assert.deepEqual(fixture.ptys[0].writes, ["hunter2\r", "explicit-secret\r", "echo plain\r\t"]);
  const recorded = (await recordedCalls(fixture, "terminal_send")).map((call) => call.input).reverse();
  assert.equal(recorded.length, 3);
  assert.equal(recorded[0].input, "[redacted]");
  assert.equal(recorded[1].input, "[redacted]");
  assert.equal(recorded[2].input, "echo plain");
  assert.deepEqual(recorded[2].keys, ["Tab"]);
  assert.ok(!JSON.stringify(recorded).includes("hunter2"));
  assert.ok(!JSON.stringify(recorded).includes("explicit-secret"));

  await call(fixture, "terminal_close", { terminal_id: id });
});

test("long output is tail-truncated and reported as truncated", async (t) => {
  const fixture = await startFixture(t);
  const { id } = await startedTerminal(fixture, "cat", "$ ");
  const lines = Array.from({ length: 2_500 }, (_, i) => `line ${i}`).join("\n");

  const sent = await call(fixture, "terminal_send", { terminal_id: id, input: "go", quiet_ms: 0, timeout: 5 }, `go\n${lines}\n$ `);
  assert.equal(sent.structuredContent!.details.truncated, true);
  assert.match(sent.content[0].text, /line 2499\n\$ \n\n\[Output truncated/);
  assert.ok(!sent.content[0].text.includes("line 100\n"));
  await call(fixture, "terminal_close", { terminal_id: id });
});

test("a timeout explains itself in the text the model reads and in details", async (t) => {
  const fixture = await startFixture(t);
  const { id } = await startedTerminal(fixture, "gdb -q", "banner\n(gdb) ");

  const timedOut = await call(
    fixture,
    "terminal_send",
    { terminal_id: id, input: "run", prompt: "\\(gdb\\)> ", quiet_ms: 0, timeout: 0.05 },
    "run\r\nstill working\r\n",
  );

  const text = timedOut.content[0].text;
  const details = timedOut.structuredContent!.details;
  assert.equal(details.status, "timeout");
  assert.match(text, /^run\nstill working\n\n\ntimeout after /);
  assert.ok(text.includes("does not match your prompt /\\(gdb\\)> /"), text);
  assert.deepEqual(Object.keys(details.timeout_diagnosis).sort(), [
    "consecutive_timeouts", "custom_prompt", "kind", "last_line", "prompt", "silent_ms", "total_waited_ms", "waited_ms",
  ]);
  assert.equal(details.timeout_diagnosis.last_line, "still working");
  assert.equal(details.timeout_diagnosis.prompt, "\\(gdb\\)> ");
  assert.equal(details.timeout_diagnosis.custom_prompt, true);
  assert.equal(details.timeout_diagnosis.consecutive_timeouts, 1);
  assert.ok(details.timeout_diagnosis.waited_ms >= 50);
  await call(fixture, "terminal_close", { terminal_id: id });
});
