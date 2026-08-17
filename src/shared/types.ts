export const LOCAL_OWNER_ID = "dev";
export const CATALOG_NAME = "local-dev";
export const WORKSPACE_ROOT = "/workspace";

export type AgentStatus = "provisioning" | "ready" | "error";
export type WorkspaceOrigin = "empty" | "git";
export type NetworkPolicy = "restricted" | "open";

export type ExecBackend = "shell" | "container";

export type ComputerConfig = {
  backend: "shell+container";
  origin: WorkspaceOrigin;
  gitUrl?: string;
  networkPolicy: NetworkPolicy;
  ready: boolean;
};

export type GatewayInfo = {
  baseUrl: string;
  modelId: string;
  api: "chat" | "responses";
  configured: boolean;
};

export type TaskStatus = "queued" | "running" | "completed" | "failed";

export type TaskEventKind = "status" | "tool" | "text" | "error";

export type TaskEvent = {
  at: number;
  kind: TaskEventKind;
  text: string;
};

export type AgentTask = {
  id: string;
  title: string;
  status: TaskStatus;
  events: TaskEvent[];
  result?: string;
  error?: string;
};

export type ComputerAgentState = {
  id: string;
  name: string;
  ownerId: typeof LOCAL_OWNER_ID;
  status: AgentStatus;
  runtime: "pi";
  computer: ComputerConfig;
  gateway: GatewayInfo;
  lastActivityAt: number;
  error?: string;
  task?: AgentTask;
};

export type CatalogAgent = {
  id: string;
  name: string;
  status: AgentStatus;
  networkPolicy: NetworkPolicy;
  lastActivityAt: number;
  createdAt: number;
};

export type CreateAgentInput = {
  name: string;
  origin: WorkspaceOrigin;
  gitUrl?: string;
  networkPolicy: NetworkPolicy;
};

export type ProvisionInput = CreateAgentInput & {
  id: string;
};

export type UpdateComputerInput = {
  name?: string;
  networkPolicy?: NetworkPolicy;
};

export type WorkspaceFileEntry = {
  name: string;
  path: string;
  kind: "file" | "directory";
  size: number;
};

export type ExecResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
  unavailable?: boolean;
};

export function isNetworkPolicy(value: unknown): value is NetworkPolicy {
  return value === "restricted" || value === "open";
}

export function isExecBackend(value: unknown): value is ExecBackend {
  return value === "shell" || value === "container";
}

export function isWorkspaceOrigin(value: unknown): value is WorkspaceOrigin {
  return value === "empty" || value === "git";
}

export function taskTitleFromPrompt(prompt: string): string {
  const line = prompt.trim().split(/\r?\n/)[0] ?? "";
  return line.length > 48 ? `${line.slice(0, 47)}…` : line;
}

export function isActiveTask(status: TaskStatus | undefined): boolean {
  return status === "queued" || status === "running";
}

export function workspacePath(input: string): string {
  const trimmed = input.trim() || WORKSPACE_ROOT;
  const withRoot = trimmed.startsWith("/") ? trimmed : `${WORKSPACE_ROOT}/${trimmed}`;
  const normalized = withRoot.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
  if (normalized !== WORKSPACE_ROOT && !normalized.startsWith(`${WORKSPACE_ROOT}/`)) {
    throw new Error(`Path must stay under ${WORKSPACE_ROOT}`);
  }
  if (normalized.split("/").includes("..")) {
    throw new Error("Path cannot include ..");
  }
  return normalized;
}
