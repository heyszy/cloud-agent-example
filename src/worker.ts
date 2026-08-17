import { getAgentByName, routeAgentRequest } from "agents";
import { Catalog, getCatalog } from "./catalog";
import { ComputerAgent, WorkspaceProxy, WorkspaceServiceProxy } from "./computer-agent";
import {
  isNetworkPolicy,
  isWorkspaceOrigin,
  type CreateAgentInput,
  type UpdateComputerInput,
} from "./shared/types";

export { Catalog, ComputerAgent, WorkspaceProxy, WorkspaceServiceProxy };

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, ctx);
    }

    const agentResponse = await routeAgentRequest(request, env);
    if (agentResponse) return agentResponse;

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

async function handleApi(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const catalog = getCatalog(env);

  try {
    if (url.pathname === "/api/agents" && request.method === "GET") {
      return Response.json({ agents: await catalog.list() });
    }

    if (url.pathname === "/api/agents" && request.method === "POST") {
      const input = await readCreateInput(request);
      const id = crypto.randomUUID();
      const now = Date.now();
      await catalog.upsert({
        id,
        name: input.name,
        status: "provisioning",
        networkPolicy: input.networkPolicy,
        lastActivityAt: now,
        createdAt: now,
      });

      ctx.waitUntil(
        (async () => {
          const agent = await getAgentByName(env.ComputerAgent, id);
          await agent.provision({ ...input, id });
        })(),
      );

      return Response.json(
        {
          id,
          name: input.name,
          status: "provisioning",
          networkPolicy: input.networkPolicy,
        },
        { status: 201 },
      );
    }

    const item = url.pathname.match(/^\/api\/agents\/([^/]+)$/);
    if (item) {
      const id = item[1];
      if (request.method === "GET") {
        const agent = await catalog.get(id);
        if (!agent) return jsonError("Agent not found", 404);
        return Response.json(agent);
      }

      if (request.method === "PATCH") {
        const existing = await catalog.get(id);
        if (!existing) return jsonError("Agent not found", 404);
        const patch = await readUpdateInput(request);
        const agent = await getAgentByName(env.ComputerAgent, id);
        const next = await agent.updateComputer(patch);
        return Response.json(next);
      }

      if (request.method === "DELETE") {
        const existing = await catalog.get(id);
        if (!existing) return jsonError("Agent not found", 404);
        const agent = await getAgentByName(env.ComputerAgent, id);
        await agent.purge();
        await catalog.remove(id);
        return new Response(null, { status: 204 });
      }
    }

    return jsonError("No such endpoint", 404);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /not found|must |cannot |only accepts|invalid|required|empty|nothing to update/i.test(
      message,
    )
      ? 400
      : 500;
    return jsonError(message, status);
  }
}

async function readCreateInput(request: Request): Promise<CreateAgentInput> {
  const body = (await request.json()) as Partial<CreateAgentInput>;
  const name = body.name?.trim();
  if (!name) throw new Error("Name cannot be empty");
  if (!isWorkspaceOrigin(body.origin)) throw new Error("Starting files must be an empty workspace or Git");
  if (!isNetworkPolicy(body.networkPolicy)) throw new Error("Network policy is invalid");
  if (body.origin === "git") {
    const gitUrl = body.gitUrl?.trim();
    if (!gitUrl) throw new Error("Git URL cannot be empty");
    if (!gitUrl.startsWith("https://")) throw new Error("Only accepts https:// Git URLs");
    return { name, origin: "git", gitUrl, networkPolicy: body.networkPolicy };
  }
  return { name, origin: "empty", networkPolicy: body.networkPolicy };
}

async function readUpdateInput(request: Request): Promise<UpdateComputerInput> {
  const body = (await request.json()) as Partial<UpdateComputerInput>;
  const patch: UpdateComputerInput = {};
  if (body.name !== undefined) {
    const name = body.name.trim();
    if (!name) throw new Error("Name cannot be empty");
    patch.name = name;
  }
  if (body.networkPolicy !== undefined) {
    if (!isNetworkPolicy(body.networkPolicy)) throw new Error("Network policy is invalid");
    patch.networkPolicy = body.networkPolicy;
  }
  if (patch.name === undefined && patch.networkPolicy === undefined) {
    throw new Error("Nothing to update");
  }
  return patch;
}

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}
