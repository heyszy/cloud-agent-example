import type { CatalogAgent, CreateAgentInput, UpdateComputerInput } from "../shared/types";

export async function listAgents(): Promise<CatalogAgent[]> {
  const data = await request<{ agents: CatalogAgent[] }>("/api/agents");
  return data.agents;
}

export async function createAgent(input: CreateAgentInput): Promise<{ id: string }> {
  return request("/api/agents", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function updateAgent(id: string, input: UpdateComputerInput): Promise<void> {
  await request(`/api/agents/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function deleteAgent(id: string): Promise<void> {
  const response = await fetch(`/api/agents/${id}`, { method: "DELETE" });
  if (!response.ok && response.status !== 204) {
    throw new Error(await readError(response));
  }
}

async function request<T>(input: RequestInfo, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  return response.json() as Promise<T>;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error || `Request failed (${response.status})`;
  } catch {
    return `Request failed (${response.status})`;
  }
}

export function formatTime(value: number): string {
  if (!value) return "Just now";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function statusLabel(status: CatalogAgent["status"]): string {
  if (status === "ready") return "Ready";
  if (status === "provisioning") return "Preparing";
  return "Failed";
}

export function policyLabel(policy: CatalogAgent["networkPolicy"]): string {
  if (policy === "restricted") return "Restricted";
  return "Open";
}

export function taskStatusLabel(status: "queued" | "running" | "completed" | "failed"): string {
  if (status === "queued") return "Queued";
  if (status === "running") return "Running";
  if (status === "completed") return "Completed";
  return "Failed";
}
