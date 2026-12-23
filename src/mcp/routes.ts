import { Router, type Response } from "express";
import { withToolLogContext } from "../observability/tool-call-recorder.js";
import { resolveClientIdentity } from "./client-identity.js";
import { McpSessionManager } from "./session-manager.js";

/** 404 tells an MCP client that its session is gone and it has to initialize again. */
function rejectSession(res: Response, sessionId: string | undefined): void {
  res.status(sessionId ? 404 : 400).json({
    jsonrpc: "2.0",
    error: sessionId
      ? { code: -32001, message: "Session not found" }
      : { code: -32000, message: "Bad Request: missing MCP session" },
    id: null,
  });
}

export function createMcpRouter(sessions: McpSessionManager): Router {
  const router = Router();

  router.post("/", async (req, res) => {
    try {
      const sessionId = req.header("mcp-session-id");
      const transport = await sessions.resolveForPost(sessionId, req.body, res);
      if (!transport) return rejectSession(res, sessionId);

      await withToolLogContext({
        session: req.header("mcp-session-id"),
        actor: res.locals.toolLogActor,
        ...resolveClientIdentity(sessions.getClientName(transport.sessionId), req),
      }, () => transport.handleRequest(req, res, req.body));
    } catch (error) {
      console.error(error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  router.get("/", async (req, res) => {
    const transport = sessions.get(req.header("mcp-session-id"), res);
    if (!transport) return rejectSession(res, req.header("mcp-session-id"));
    await withToolLogContext({
      session: req.header("mcp-session-id"),
      actor: res.locals.toolLogActor,
    }, () => transport.handleRequest(req, res));
  });

  router.delete("/", async (req, res) => {
    const transport = sessions.get(req.header("mcp-session-id"), res);
    if (!transport) return rejectSession(res, req.header("mcp-session-id"));
    await withToolLogContext({
      session: req.header("mcp-session-id"),
      actor: res.locals.toolLogActor,
    }, () => transport.handleRequest(req, res));
  });

  return router;
}
