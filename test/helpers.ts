import { createHash } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RemoteAppConfig } from "../src/config.js";
import { AuthStateStore } from "../src/auth/state-store.js";

export function makeConfig(overrides: Partial<RemoteAppConfig["oauth"]> = {}): RemoteAppConfig {
  return {
    mode: "remote",
    port: 0,
    publicBaseUrl: "https://mcp.example.test",
    commandPath: {
      userBinDir: "/unused/user-bin",
      repoBinDir: "/unused/repo-bin",
    },
    upstreams: { timeoutMs: 60_000, upstreams: [] },
    terminal: { maxCount: 8, idleTimeoutSeconds: 1_800 },
    toolLogs: {
      dir: "/unused/tool-logs",
      maxCalls: 10_000,
    },
    oauth: {
      clients: [{
        clientId: "chatgpt",
        name: "ChatGPT",
        authentication: "confidential",
        secret: "client-secret-123456789012345678901234567890",
        redirectUris: [
          { type: "exact", value: "https://client.example.test/callback" },
          { type: "prefix", value: "https://chatgpt.com/connector/oauth/" },
        ],
      }],
      adminPassword: "admin-password",
      resourceAliases: [],
      ...overrides,
    },
    paths: {
      configDir: "/unused",
      envFile: "/unused/env",
      shellEnvFile: null,
      stateFile: "/unused/state.json",
      oauthClientsFile: "/unused/oauth-clients.yaml",
      shellsDbFile: "/unused/shells.db",
      userBinDir: "/unused/user-bin",
      repoBinDir: "/unused/repo-bin",
    },
  };
}

export async function makeStore(): Promise<{ store: AuthStateStore; dir: string; stateFile: string }> {
  const dir = await mkdtemp(join(tmpdir(), "mcp-shell-test-"));
  const stateFile = join(dir, "state.json");
  const store = new AuthStateStore(dir, stateFile);
  await store.load();
  return { store, dir, stateFile };
}

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** Polls until `probe` returns a defined value; throws after `timeoutMs`. */
export async function waitUntil<T>(probe: () => T | undefined | Promise<T | undefined>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out after ${timeoutMs}ms`);
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
