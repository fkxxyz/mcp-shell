import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { LocalAppConfig } from "../src/config.js";
import { createApp } from "../src/http/app.js";
import { waitUntil } from "./helpers.js";

const MINUTE = 60_000;

async function startService(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "mcp-session-"));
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
  const runtime = await createApp(config);
  const server = await new Promise<Server>((resolve) => {
    const listener = runtime.app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await runtime.close();
    await rm(dir, { recursive: true, force: true });
  });
  return { url, project };
}

function post(url: string, body: unknown, session?: string, signal?: AbortSignal) {
  return fetch(url, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(session ? { "mcp-session-id": session } : {}),
    },
    body: JSON.stringify(body),
  });
}

async function openSession(url: string): Promise<string> {
  const response = await post(url, {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "session-test", version: "1" } },
  });
  await response.text();
  return response.headers.get("mcp-session-id")!;
}

async function ping(url: string, session?: string): Promise<number> {
  const response = await post(url, { jsonrpc: "2.0", id: 2, method: "ping" }, session);
  await response.text();
  return response.status;
}

function callTool(url: string, session: string, name: string, args: object, signal?: AbortSignal) {
  return post(url, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name, arguments: args } }, session, signal);
}

// The clock is mocked, so the test timeout, not waitUntil's deadline, bounds a failure.
test("an idle session is dropped when another opens while a streaming one stays", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { url } = await startService(t);
  const idle = await openSession(url);
  const streaming = await openSession(url);
  const stream = new AbortController();
  t.after(() => stream.abort());
  const opened = await fetch(url, {
    signal: stream.signal,
    headers: { accept: "text/event-stream", "mcp-session-id": streaming },
  });
  assert.equal(opened.status, 200);

  t.mock.timers.tick(29 * MINUTE);
  await openSession(url);
  assert.equal(await ping(url, idle), 200);

  t.mock.timers.tick(30 * MINUTE);
  await openSession(url);
  assert.equal(await ping(url, idle), 404);
  assert.equal(await ping(url, streaming), 200);
  assert.equal(await ping(url), 400);
});

test("dropping a session leaves a command running after its client disconnected", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { url, project } = await startService(t);
  const session = await openSession(url);
  const created = await (await callTool(url, session, "create_shell", { cwd: project })).text();
  const shellId = Number(/"shell_id":(\d+)/.exec(created)![1]);

  const client = new AbortController();
  const running = callTool(url, session, "bash", {
    shell_id: shellId,
    command: "touch started; while [ ! -e release ]; do sleep 0.02; done; touch finished",
  }, client.signal).then((response) => response.text()).catch(() => {});
  const exists = (name: string) => access(join(project, name)).then(() => true, () => undefined);
  await waitUntil(() => exists("started"), 3_000);
  client.abort();
  await running;

  // Retried because the server learns of the disconnect asynchronously.
  do {
    t.mock.timers.tick(30 * MINUTE);
    await openSession(url);
  } while (await ping(url, session) !== 404);
  await writeFile(join(project, "release"), "");
  await waitUntil(() => exists("finished"), 3_000);
});
