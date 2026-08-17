import { Agent, type AgentMessage, type AgentTool } from "@earendil-works/pi-agent-core";
import { Type, createModels, createProvider, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { openAIResponsesApi } from "@earendil-works/pi-ai/api/openai-responses.lazy";
import { missingModelKeyMessage, resolveGateway, type GatewayEnv } from "./model";
import { workspacePath } from "./shared/types";

export type { AgentMessage };
export type PiAgent = Agent;

export const PI_SESSION_KEY = "pi.messages";
export const PI_MAX_TURNS = 16;
export const PI_MAX_SESSION_MESSAGES = 80;

const PROVIDER_ID = "platform";

export type WorkspaceFiles = {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
};

function platformAuth(apiKey: string) {
  return {
    apiKey: {
      name: "Platform gateway",
      resolve: async () => ({ auth: { apiKey } }),
    },
  };
}

function modelBase(env: GatewayEnv) {
  const gateway = resolveGateway(env);
  return {
    gateway,
    fields: {
      id: gateway.modelId,
      name: gateway.modelId,
      provider: PROVIDER_ID,
      baseUrl: gateway.baseUrl,
      reasoning: false,
      input: ["text"] as ("text")[],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 128_000,
      maxTokens: 8192,
    },
  };
}

/** Pi adapter for the existing platform gateway. */
export function createPlatformPi(env: GatewayEnv) {
  const apiKey = env.API_KEY?.trim();
  if (!apiKey || !resolveGateway(env).configured) {
    throw new Error(missingModelKeyMessage());
  }

  const { gateway, fields } = modelBase(env);
  const models = createModels();

  if (gateway.api === "responses") {
    const model: Model<"openai-responses"> = {
      ...fields,
      api: "openai-responses",
      compat: {
        supportsDeveloperRole: false,
        supportsLongCacheRetention: false,
      },
    };
    models.setProvider(
      createProvider({
        id: PROVIDER_ID,
        name: "Platform gateway",
        baseUrl: gateway.baseUrl,
        auth: platformAuth(apiKey),
        models: [model],
        api: openAIResponsesApi(),
      }),
    );
    return { models, model, gateway, apiKey };
  }

  const model: Model<"openai-completions"> = {
    ...fields,
    api: "openai-completions",
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      maxTokensField: "max_tokens",
    },
  };
  models.setProvider(
    createProvider({
      id: PROVIDER_ID,
      name: "Platform gateway",
      baseUrl: gateway.baseUrl,
      auth: platformAuth(apiKey),
      models: [model],
      api: openAICompletionsApi(),
    }),
  );
  return { models, model, gateway, apiKey };
}

const readParams = Type.Object({
  path: Type.String({ description: "Absolute path under /workspace" }),
});

const writeParams = Type.Object({
  path: Type.String({ description: "Absolute path under /workspace" }),
  content: Type.String({ description: "File contents" }),
});

export function createWorkspacePiTools(files: WorkspaceFiles): AgentTool[] {
  const read: AgentTool<typeof readParams> = {
    name: "read",
    label: "Read",
    description: "Read a UTF-8 file under /workspace.",
    parameters: readParams,
    executionMode: "sequential",
    execute: async (_toolCallId, params) => {
      const path = workspacePath(params.path);
      const text = await files.readFile(path);
      return { content: [{ type: "text", text }], details: { path } };
    },
  };

  const write: AgentTool<typeof writeParams> = {
    name: "write",
    label: "Write",
    description: "Write a UTF-8 file under /workspace.",
    parameters: writeParams,
    executionMode: "sequential",
    execute: async (_toolCallId, params) => {
      const path = workspacePath(params.path);
      await files.writeFile(path, params.content);
      return {
        content: [{ type: "text", text: `Wrote ${path}` }],
        details: { path },
      };
    },
  };

  return [read, write];
}

const PATH = Type.String({ description: "Absolute path under /workspace" });

const COMPUTER_TOOL_SCHEMAS = {
  read: Type.Object({
    path: PATH,
    offset: Type.Optional(Type.Number()),
    byteOffset: Type.Optional(Type.Number()),
    limit: Type.Optional(Type.Number()),
  }),
  ls: Type.Object({
    path: PATH,
    limit: Type.Optional(Type.Number()),
    offset: Type.Optional(Type.Number()),
  }),
  find: Type.Object({
    path: Type.Optional(Type.String({ description: "Directory to search. Default /workspace" })),
    pattern: Type.String({ description: "Glob pattern" }),
    limit: Type.Optional(Type.Number()),
    offset: Type.Optional(Type.Number()),
  }),
  grep: Type.Object({
    path: Type.Optional(Type.String({ description: "Directory or file to search. Default /workspace" })),
    query: Type.String({ description: "Text or regex to search for" }),
    include: Type.Optional(Type.String()),
    regex: Type.Optional(Type.Boolean()),
    ignoreCase: Type.Optional(Type.Boolean()),
    context: Type.Optional(Type.Number()),
    limit: Type.Optional(Type.Number()),
    offset: Type.Optional(Type.Number()),
  }),
  write: Type.Object({
    path: PATH,
    content: Type.String({ description: "Full file contents" }),
  }),
  edit: Type.Object({
    path: PATH,
    edits: Type.Array(
      Type.Object({
        oldText: Type.String(),
        newText: Type.String(),
      }),
    ),
  }),
  delete: Type.Object({
    path: PATH,
    recursive: Type.Optional(Type.Boolean()),
  }),
  exec: Type.Object({
    command: Type.String({ description: "Command to run" }),
    cwd: Type.Optional(Type.String({ description: "Working directory under /workspace" })),
    backend: Type.Optional(Type.String({ description: "shell or container" })),
  }),
} as const;

const MUTATING_TOOLS = new Set(["write", "edit", "delete", "exec"]);

const TOOL_LABELS: Record<string, string> = {
  read: "Read",
  ls: "List",
  find: "Find",
  grep: "Grep",
  write: "Write",
  edit: "Edit",
  delete: "Delete",
  exec: "Exec",
};

export function wrapComputerTools(
  tools: Record<string, { description?: unknown; execute?: (...args: never[]) => unknown }>,
): AgentTool[] {
  const wrapped: AgentTool[] = [];
  for (const [name, tool] of Object.entries(tools)) {
    const parameters = COMPUTER_TOOL_SCHEMAS[name as keyof typeof COMPUTER_TOOL_SCHEMAS];
    if (!parameters || !tool) continue;
    wrapped.push({
      name,
      label: TOOL_LABELS[name] ?? name,
      description: typeof tool.description === "string" ? tool.description : name,
      parameters,
      executionMode: MUTATING_TOOLS.has(name) ? "sequential" : "parallel",
      execute: async (_toolCallId, params, signal) => {
        const record = params as { path?: unknown; cwd?: unknown };
        if (typeof record.path === "string" && record.path.trim()) workspacePath(record.path);
        if (typeof record.cwd === "string" && record.cwd.trim()) workspacePath(record.cwd);
        const output = await executeAiTool(tool, params, signal);
        return {
          content: [{ type: "text", text: toolOutputText(output) }],
          details: output,
        };
      },
    });
  }
  return wrapped;
}

export type CreatePiAgentOptions = {
  tools?: AgentTool[];
  systemPrompt?: string;
  messages?: AgentMessage[];
  sessionId?: string;
  maxTurns?: number;
};

export function createPiAgent(env: GatewayEnv, options: CreatePiAgentOptions = {}) {
  const { models, model, apiKey } = createPlatformPi(env);
  let turns = 0;
  const maxTurns = options.maxTurns ?? PI_MAX_TURNS;
  return new Agent({
    initialState: {
      systemPrompt: options.systemPrompt ?? "You are a concise assistant. Reply in English. Do not call tools unless asked.",
      model,
      thinkingLevel: "minimal",
      tools: options.tools ?? [],
      messages: options.messages ?? [],
    },
    streamFn: models.streamSimple.bind(models),
    getApiKey: () => apiKey,
    toolExecution: "sequential",
    sessionId: options.sessionId,
    shouldStopAfterTurn: async () => {
      turns += 1;
      return turns >= maxTurns;
    },
  });
}

export function assistantText(agent: Agent): string {
  return messageText(agent.state.messages);
}

export function lastAssistantText(agent: Agent): string {
  for (let index = agent.state.messages.length - 1; index >= 0; index -= 1) {
    const message = agent.state.messages[index];
    if (message.role !== "assistant") continue;
    const text = messageText([message]);
    if (text) return text;
  }
  return "";
}

export function clipPiSession(messages: AgentMessage[]): AgentMessage[] {
  return messages.length > PI_MAX_SESSION_MESSAGES
    ? messages.slice(-PI_MAX_SESSION_MESSAGES)
    : messages;
}

function messageText(messages: AgentMessage[]): string {
  const parts: string[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === "text" && block.text) parts.push(block.text);
    }
  }
  return parts.join("");
}

async function executeAiTool(
  tool: { execute?: (...args: never[]) => unknown },
  params: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  if (typeof tool.execute !== "function") {
    throw new Error("Tool has no execute");
  }
  const result = await (
    tool.execute as (input: unknown, options: { abortSignal?: AbortSignal }) => unknown
  )(params, { abortSignal: signal });
  if (result && typeof result === "object" && Symbol.asyncIterator in result) {
    let last: unknown;
    for await (const chunk of result as AsyncIterable<unknown>) {
      last = chunk;
    }
    return last;
  }
  return result;
}

function toolOutputText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const record = value as { error?: unknown; output?: unknown };
    if (typeof record.error === "string") return record.error;
    if (typeof record.output === "string" && record.output.trim()) return record.output;
  }
  try {
    return clipText(JSON.stringify(value), 12_000);
  } catch {
    return String(value);
  }
}

function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
