import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { applyCommandPath, type CommandPathPolicy } from "./command-path.js";
import { loadOAuthClients, type OAuthClient } from "./auth/oauth-clients.js";
import { loadUpstreamConfig, type UpstreamConfig } from "./upstream/config.js";

const execFileAsync = promisify(execFile);

type EnvMap = Record<string, string>;

export type ConnectionMode = "local" | "remote";

type BaseAppConfig = {
  port: number;
  commandPath: CommandPathPolicy;
  webPassword?: string;
  observabilityToken?: string;
  upstreams: UpstreamConfig;
  terminal: {
    maxCount: number;
    idleTimeoutSeconds: number;
  };
  toolLogs: {
    dir: string;
    maxCalls: number;
  };
  paths: {
    configDir: string;
    envFile: string;
    shellEnvFile: string | null;
    stateFile: string;
    oauthClientsFile?: string;
    upstreamsFile?: string;
    shellsDbFile: string;
    userBinDir: string;
    repoBinDir: string;
  };
};

export type LocalAppConfig = BaseAppConfig & {
  mode: "local";
};

export type RemoteAppConfig = BaseAppConfig & {
  mode: "remote";
  publicBaseUrl: string;
  oauth: {
    clients: OAuthClient[];
    legacyClientId?: string;
    adminPassword: string;
    resourceAliases: string[];
  };
};

export type AppConfig = LocalAppConfig | RemoteAppConfig;

export async function loadConfig(): Promise<AppConfig> {
  const configDir = join(homedir(), ".mcp-shell");
  const envFile = join(configDir, "env");
  const stateFile = join(configDir, "state.json");
  const oauthClientsFile = join(configDir, "oauth-clients.yaml");
  const upstreamsFile = join(configDir, "upstreams.yaml");
  const shellsDbFile = join(configDir, "shells.db");
  const userBinDir = join(configDir, "bin");
  const repoBinDir = fileURLToPath(new URL("../bin/", import.meta.url));

  const serverEnv = await readServerEnvFile(configDir, envFile);
  const shellEnvFile = serverEnv.SHELL_ENV_FILE
    ? resolveConfiguredPath(serverEnv.SHELL_ENV_FILE, configDir)
    : null;

  if (shellEnvFile) {
    const shellEnv = await sourceShellEnvironment(shellEnvFile);
    replaceProcessEnvironment(shellEnv);
  }

  // The MCP server's own configuration is authoritative over the sourced
  // user environment. This prevents unrelated shell variables from changing
  // server behavior (for example PORT or PUBLIC_BASE_URL).
  Object.assign(process.env, serverEnv);

  await mkdir(userBinDir, { recursive: true, mode: 0o700 });
  await chmod(userBinDir, 0o700);

  const commandPath: CommandPathPolicy = { userBinDir, repoBinDir };
  replaceProcessEnvironment(applyCommandPath(process.env, commandPath) as EnvMap);

  const mode = parseConnectionMode(process.env.MODE);
  const toolLogDir = process.env.TOOL_LOG_DIR
    ? resolveConfiguredPath(process.env.TOOL_LOG_DIR, configDir)
    : join(configDir, "tool-logs");
  const toolLogMaxCalls = parsePositiveInteger(process.env.TOOL_LOG_MAX_CALLS, 10_000);
  const webPassword = process.env.WEB_PASSWORD || undefined;
  const observabilityToken = process.env.OBSERVABILITY_TOKEN || undefined;
  const common = {
    port: Number(process.env.PORT ?? 3000),
    commandPath,
    webPassword,
    observabilityToken,
    toolLogs: { dir: toolLogDir, maxCalls: toolLogMaxCalls },
    terminal: {
      maxCount: parsePositiveInteger(process.env.TERMINAL_MAX_COUNT, 8),
      idleTimeoutSeconds: parsePositiveInteger(process.env.TERMINAL_IDLE_TIMEOUT, 1_800),
    },
    paths: { configDir, envFile, shellEnvFile, stateFile, oauthClientsFile, upstreamsFile, shellsDbFile, userBinDir, repoBinDir },
  };

  const port = common.port;
  if (mode === "local") {
    const upstreams = await loadUpstreamConfig(upstreamsFile, { port });
    return { ...common, mode, upstreams };
  }

  const publicBaseUrl = validatePublicBaseUrl(
    mustEnv("PUBLIC_BASE_URL", envFile).replace(/\/+$/, ""),
  );
  const oauthClients = await loadOAuthClients(oauthClientsFile, process.env);
  const upstreams = await loadUpstreamConfig(upstreamsFile, { port, publicBaseUrl });

  return {
    ...common,
    mode,
    publicBaseUrl,
    upstreams,
    oauth: {
      clients: oauthClients.clients,
      ...(oauthClients.legacy ? { legacyClientId: oauthClients.clients[0]?.clientId } : {}),
      adminPassword: mustEnv("ADMIN_PASSWORD", envFile),
      resourceAliases: parseOAuthResourceAliases(process.env.OAUTH_RESOURCE_ALIASES),
    },
  };
}

async function readServerEnvFile(configDir: string, envFile: string): Promise<EnvMap> {
  await mkdir(configDir, { recursive: true, mode: 0o700 });
  await chmod(configDir, 0o700);

  try {
    return parseEnvFile(await readFile(envFile, "utf8"));
  } catch (error: any) {
    if (error?.code !== "ENOENT") throw error;

    const template = [
      "# MCP Shell configuration",
      "MODE=remote",
      "PUBLIC_BASE_URL=https://mcp.example.com",
      "# Optional HTTPS identifiers that name the same protected MCP resource:",
      "OAUTH_RESOURCE_ALIASES=",
      "ADMIN_PASSWORD=CHANGE_ME",
      "PORT=3000",
      "# Tool call history. Complete calls are retained by count; full payloads remain gzip-compressed.",
      "TOOL_LOG_DIR=",
      "TOOL_LOG_MAX_CALLS=10000",
      "# Optional read-only Web Console. Its Basic credential also authorizes /api/v1.",
      "WEB_PASSWORD=",
      "# Optional bearer token for the read-only /api/v1 observability API.",
      "OBSERVABILITY_TOKEN=",
      "# Interactive terminals: maximum count (running plus retained exited) and default idle timeout in seconds.",
      "TERMINAL_MAX_COUNT=8",
      "TERMINAL_IDLE_TIMEOUT=1800",
      "# Optional upstream MCP servers (Streamable HTTP) are listed in ~/.mcp-shell/upstreams.yaml.",
      "# Optional shell file to source at startup for PATH and other user environment variables:",
      "SHELL_ENV_FILE=~/.shellenv",
      "",
    ].join("\n");

    await writeFile(envFile, template, { mode: 0o600 });
    await chmod(envFile, 0o600);
    const oauthClientsFile = join(configDir, "oauth-clients.yaml");
    try {
      await stat(oauthClientsFile);
    } catch (oauthError: any) {
      if (oauthError?.code !== "ENOENT") throw oauthError;
      await writeFile(oauthClientsFile, [
        "version: 1",
        "clients: []",
        "",
        "# Add one entry per OAuth client. See README.md for the schema.",
        "",
      ].join("\n"), { mode: 0o600 });
      await chmod(oauthClientsFile, 0o600);
    }

    throw new Error(`Created config templates at ${envFile} and ${oauthClientsFile}. Edit them, then start the server again.`);
  }
}

export function parseConnectionMode(value: string | undefined): ConnectionMode {
  if (value == null || value === "") return "remote";
  if (value === "local" || value === "remote") return value;
  throw new Error(`Invalid MODE: ${value}. Expected local or remote.`);
}

export function parseOAuthResourceAliases(value: string | undefined): string[] {
  if (!value) return [];

  const aliases = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const alias of aliases) validateOAuthResourceIdentifier(alias, "OAUTH_RESOURCE_ALIASES entry");

  return [...new Set(aliases)];
}

export function listenHostForMode(mode: ConnectionMode): "127.0.0.1" | "0.0.0.0" {
  return mode === "local" ? "127.0.0.1" : "0.0.0.0";
}

export function parseEnvFile(raw: string): EnvMap {
  const env: EnvMap = {};

  for (const originalLine of raw.split(/\r?\n/)) {
    const line = originalLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eq = line.indexOf("=");
    if (eq <= 0) continue;

    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    env[key] = value;
  }

  return env;
}

export function resolveConfiguredPath(path: string, configDir: string): string {
  const expanded = path === "~"
    ? homedir()
    : path.startsWith("~/")
      ? join(homedir(), path.slice(2))
      : path;

  return isAbsolute(expanded) ? expanded : resolve(configDir, expanded);
}

export async function sourceShellEnvironment(shellEnvFile: string): Promise<EnvMap> {
  try {
    const { stdout } = await execFileAsync(
      "/bin/bash",
      [
        "--noprofile",
        "--norc",
        "-c",
        'set -a; source "$1" >&2 || exit $?; env -0',
        "mcp-shell-env",
        shellEnvFile,
      ],
      {
        env: process.env,
        encoding: "buffer",
        maxBuffer: 4 * 1024 * 1024,
      },
    );

    return parseNullSeparatedEnvironment(stdout as Buffer);
  } catch (error: any) {
    const detail = Buffer.isBuffer(error?.stderr)
      ? error.stderr.toString("utf8").trim()
      : typeof error?.stderr === "string"
        ? error.stderr.trim()
        : "";
    const suffix = detail ? `: ${detail}` : "";
    throw new Error(`Failed to load shell environment from ${shellEnvFile}${suffix}`, { cause: error });
  }
}

export function parseNullSeparatedEnvironment(raw: Buffer): EnvMap {
  const env: EnvMap = {};

  for (const entry of raw.toString("utf8").split("\0")) {
    if (!entry) continue;
    const eq = entry.indexOf("=");
    if (eq <= 0) continue;
    env[entry.slice(0, eq)] = entry.slice(eq + 1);
  }

  return env;
}

function replaceProcessEnvironment(env: EnvMap): void {
  for (const key of Object.keys(process.env)) {
    if (!(key in env)) delete process.env[key];
  }
  Object.assign(process.env, env);
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (value == null || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function mustEnv(name: string, envFile: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required configuration: ${name}`);
  if (value === "CHANGE_ME") {
    throw new Error(`Configuration ${name} is still CHANGE_ME in ${envFile}`);
  }
  return value;
}

function validatePublicBaseUrl(value: string): string {
  validateOAuthResourceIdentifier(value, "PUBLIC_BASE_URL");
  const url = new URL(value);
  if (url.pathname !== "/" || url.search) {
    throw new Error(`Invalid PUBLIC_BASE_URL: ${value}. Expected an HTTPS origin without path, query, credentials, or fragment.`);
  }
  return value;
}

function validateOAuthResourceIdentifier(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidOAuthResourceIdentifier(value, name);
  }

  if (!/^https:\/\//i.test(value) || url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw invalidOAuthResourceIdentifier(value, name);
  }

  return value;
}

function invalidOAuthResourceIdentifier(value: string, name: string): Error {
  return new Error(
    `Invalid ${name}: ${value}. Expected an absolute HTTPS URL without credentials or fragment.`,
  );
}
