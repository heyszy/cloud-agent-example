import { APICallError } from "ai";

export function missingModelKeyMessage(): string {
  return "Platform model is not configured. Copy .dev.vars.example to .dev.vars, set API_KEY, MODEL_BASE_URL, and MODEL_ID, then restart the dev server.";
}

export type ModelApi = "chat" | "responses";

export type GatewayEnv = {
  API_KEY?: string;
  MODEL_BASE_URL?: string;
  MODEL_ID?: string;
  MODEL_API?: string;
};

export function resolveModelApi(value: string | undefined): ModelApi {
  return value?.trim().toLowerCase() === "responses" ? "responses" : "chat";
}

export function resolveGateway(env: GatewayEnv): {
  baseUrl: string;
  modelId: string;
  api: ModelApi;
  configured: boolean;
} {
  const baseUrl = env.MODEL_BASE_URL?.trim() ? normalizeModelBaseUrl(env.MODEL_BASE_URL) : "";
  const modelId = env.MODEL_ID?.trim() || "";
  return {
    baseUrl,
    modelId,
    api: resolveModelApi(env.MODEL_API),
    configured: Boolean(env.API_KEY?.trim() && baseUrl && modelId),
  };
}

/**
 * The SDK appends /chat/completions or /responses to baseURL.
 * If someone pastes a full endpoint URL, strip the path first so we do not
 * hit .../chat/completions/responses and get a 404.
 */
export function normalizeModelBaseUrl(input: string): string {
  let url = input.trim();
  try {
    const parsed = new URL(url);
    parsed.pathname = parsed.pathname
      .replace(/\/+$/, "")
      .replace(/\/v1\/chat\/completions$/i, "/v1")
      .replace(/\/chat\/completions$/i, "")
      .replace(/\/v1\/responses$/i, "/v1")
      .replace(/\/responses$/i, "");
    if (parsed.pathname === "") parsed.pathname = "/";
    return parsed.toString().replace(/\/$/, parsed.pathname === "/" ? "/" : "");
  } catch {
    return url.replace(/\/+$/, "");
  }
}

export function formatGatewayError(error: unknown, env: GatewayEnv): string {
  const { baseUrl, modelId, api } = resolveGateway(env);
  const flavor = api === "responses" ? "Responses" : "Chat Completions";
  const lines = [`Gateway ${baseUrl} · model ${modelId} · ${flavor}`];
  const call = findApiCallError(error);
  if (call) {
    if (call.statusCode) lines.push(`HTTP ${call.statusCode}`);
    if (call.url) lines.push(call.url);
    const body = clip(call.responseBody);
    if (body) lines.push(body);
    if (call.message && call.message !== "Not Found") lines.push(call.message);
  } else if (error instanceof Error) {
    lines.push(error.message);
  } else {
    lines.push(String(error));
  }
  return redactSecrets(lines.join("\n"), env);
}

export function redactSecrets(message: string, env: GatewayEnv): string {
  const key = env.API_KEY?.trim();
  return key ? message.split(key).join("[redacted]") : message;
}

function findApiCallError(error: unknown): APICallError | undefined {
  let current = error;
  for (let i = 0; i < 5 && current; i++) {
    if (APICallError.isInstance(current)) return current;
    current = current instanceof Error ? current.cause : undefined;
  }
  return undefined;
}

function clip(text: string | undefined, max = 800): string {
  if (!text) return "";
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}
