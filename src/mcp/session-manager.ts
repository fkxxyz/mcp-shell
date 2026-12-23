import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { CommandPathPolicy } from "../command-path.js";
import type { FileMutationCoordinator } from "../host/file-mutation-coordinator.js";
import type { ProcessSupervisor } from "../host/process-supervisor.js";
import type { ToolCallRecorder } from "../observability/tool-call-recorder.js";
import type { ShellStore } from "../shell-store.js";
import type { SkillCatalog } from "../skills.js";
import type { TerminalManager } from "../terminal/terminal-manager.js";
import type { InvocationGate } from "../tools/invocation-gate.js";
import type { LSPServerManager } from "../tools/lsp.js";
import type { UpstreamSet } from "../upstream/proxy.js";
import { createMcpServer } from "./server.js";

const SESSION_IDLE_MS = 30 * 60_000;

type Session = {
  transport: StreamableHTTPServerTransport;
  server: McpServer;
  openResponses: number;
  idleSince: number;
};

export class McpSessionManager {
  private readonly sessions = new Map<string, Session>();
  private closing = false;
  private closePromise: Promise<void> | undefined;

  constructor(
    private readonly invocations: InvocationGate,
    private readonly shells: ShellStore,
    private readonly recorder: ToolCallRecorder,
    private readonly commandPath: CommandPathPolicy,
    private readonly skills: SkillCatalog,
    private readonly mutations: FileMutationCoordinator,
    private readonly processes: ProcessSupervisor,
    private readonly lspManager: LSPServerManager,
    private readonly terminals: TerminalManager,
    private readonly upstreams: UpstreamSet,
  ) {}

  /** Looks up a live session for one request; the session is in use until that response closes. */
  get(sessionId: string | undefined, response: ServerResponse): StreamableHTTPServerTransport | undefined {
    const session = sessionId ? this.sessions.get(sessionId) : undefined;
    if (!session) return undefined;
    session.idleSince = Date.now();
    if (!response.closed) {
      session.openResponses += 1;
      response.once("close", () => {
        session.openResponses -= 1;
        session.idleSince = Date.now();
      });
    }
    return session.transport;
  }

  getClientName(sessionId: string | undefined): string | undefined {
    return sessionId ? this.sessions.get(sessionId)?.server.server.getClientVersion()?.name : undefined;
  }

  async resolveForPost(
    sessionId: string | undefined,
    body: unknown,
    response: ServerResponse,
  ): Promise<StreamableHTTPServerTransport | undefined> {
    const existing = this.get(sessionId, response);
    if (existing) return existing;
    if (this.closing) return undefined;
    if (sessionId || !isInitializeRequest(body)) return undefined;

    this.dropIdle();
    let transport: StreamableHTTPServerTransport;
    const server = createMcpServer(
      this.invocations,
      this.shells,
      this.recorder,
      this.commandPath,
      this.skills,
      this.mutations,
      this.processes,
      this.lspManager,
      this.terminals,
      this.upstreams,
    );
    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: async (id) => {
        if (this.closing) {
          await transport.close();
          return;
        }
        this.sessions.set(id, { transport, server, openResponses: 0, idleSince: Date.now() });
      },
    });

    transport.onclose = () => {
      const id = transport.sessionId;
      if (id) this.sessions.delete(id);
    };
    await server.connect(transport);
    if (this.closing) {
      await transport.close();
      return undefined;
    }
    return transport;
  }

  stopAccepting(): void {
    this.closing = true;
  }

  closeStandaloneStreams(): void {
    for (const { transport } of this.sessions.values()) {
      transport.closeStandaloneSSEStream();
    }
  }

  close(): Promise<void> {
    this.stopAccepting();
    this.closePromise ??= this.closeTransports();
    return this.closePromise;
  }

  // No close() here: it aborts handlers still running for a client that only disconnected.
  private dropIdle(): void {
    const cutoff = Date.now() - SESSION_IDLE_MS;
    for (const [id, session] of this.sessions) {
      if (session.openResponses === 0 && session.idleSince <= cutoff) this.sessions.delete(id);
    }
  }

  private async closeTransports(): Promise<void> {
    while (this.sessions.size > 0) {
      const transports = [...this.sessions.values()].map((entry) => entry.transport);
      this.sessions.clear();
      await Promise.allSettled(transports.map((transport) => transport.close()));
    }
  }
}
