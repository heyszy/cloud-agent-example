import {
  type DurableObjectStorageLike,
  type WorkspaceEgressPolicy,
  Workspace,
  WorkspaceProxy,
  WorkspaceServiceProxy,
} from "@cloudflare/computer";
import {
  CloudflareContainerBackend,
  withWorkspaceContainer,
} from "@cloudflare/computer/backends/container";
import { WorkerShellBackend } from "@cloudflare/computer/backends/worker-shell";
import { createGitClient } from "@cloudflare/computer/git";
import curl from "@cloudflare/computer/shell/curl";
import { createAITools } from "@cloudflare/computer/tools";
import { Agent, callable } from "agents";
import { type ToolSet } from "ai";
import { getCatalog } from "./catalog";
import { formatGatewayError, missingModelKeyMessage, resolveGateway } from "./model";
import {
  PI_SESSION_KEY,
  clipPiSession,
  createPiAgent,
  lastAssistantText,
  wrapComputerTools,
  type PiAgent,
  type AgentMessage,
} from "./pi";
import {
  LOCAL_OWNER_ID,
  WORKSPACE_ROOT,
  isActiveTask,
  isExecBackend,
  taskTitleFromPrompt,
  type AgentTask,
  type ComputerAgentState,
  type ExecBackend,
  type ExecResult,
  type NetworkPolicy,
  type ProvisionInput,
  type TaskEventKind,
  type UpdateComputerInput,
  type WorkspaceFileEntry,
  workspacePath,
} from "./shared/types";

export { WorkspaceProxy, WorkspaceServiceProxy };

function workspaceRef(ctx: DurableObjectState) {
  return { binding: "ComputerAgent", id: ctx.id.toString() };
}

const EMPTY_README = `# Workspace

This computer is empty. Files live in /workspace and persist across refreshes.
`;

const SYSTEM_PROMPT = [
  "You work on a Cloudflare Computer. The working directory is /workspace.",
  "Use the fewest tools for simple questions. Once you have the answer, reply in English immediately. Do not keep probing the workspace.",
  "To check Python or Node versions: one exec, backend container, command python3 -V or node -v.",
  "Version commands write to stderr. Read output, stdout, and stderr from exec. Do not retry just because stdout is empty.",
  "Use write / edit to change files; use read / ls to inspect them. Do not use exec cat / ls instead.",
  "Use the container only for npm, pip, tests, or real binaries. Do not run a dozen execs just to confirm a command exists.",
].join("\n");

class ComputerAgentBase extends Agent<Env, ComputerAgentState> {}

export class ComputerAgent extends withWorkspaceContainer(ComputerAgentBase) {
  initialState: ComputerAgentState = {
    id: "",
    name: "",
    ownerId: LOCAL_OWNER_ID,
    status: "provisioning",
    runtime: "pi",
    computer: {
      backend: "shell+container",
      origin: "empty",
      networkPolicy: "restricted",
      ready: false,
    },
    gateway: {
      baseUrl: "",
      modelId: "",
      api: "chat",
      configured: false,
    },
    lastActivityAt: 0,
  };

  private taskAbort?: AbortController;
  private piRun?: PiAgent;
  private containerBackend?: CloudflareContainerBackend;
  private workspaceInstance?: Workspace;

  get workspace(): Workspace {
    return this.ensureWorkspace();
  }

  override onStart() {
    this.setState({
      ...this.state,
      computer: {
        ...this.state.computer,
        backend: "shell+container",
      },
      gateway: resolveGateway(this.env),
    });
  }

  override async fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === "/ws") {
      this.ensureWorkspace();
      return this.containerBackend!.handleFetch(request);
    }
    return super.fetch(request);
  }

  async __getWorkspaceStub() {
    await this.workspace.ready();
    return this.workspace.stub();
  }

  private ensureWorkspace(): Workspace {
    if (this.workspaceInstance) return this.workspaceInstance;

    this.containerBackend = new CloudflareContainerBackend({
      id: "container",
      container: () => this,
      workspace: workspaceRef(this.ctx),
      egress: egressForPolicy(this.state.computer.networkPolicy),
    });

    this.workspaceInstance = new Workspace({
      storage: this.ctx.storage as unknown as DurableObjectStorageLike,
      git: createGitClient(),
      defaultGitIdentity: { name: "Agent", email: "agent@cloud-agent.local" },
      backends: [
        new WorkerShellBackend({
          id: "shell",
          loader: this.env.LOADER,
          workspace: workspaceRef(this.ctx),
          ctx: this.ctx,
          commands: [curl],
        }),
        this.containerBackend,
      ],
    });
    return this.workspaceInstance;
  }

  @callable()
  async provision(input: ProvisionInput): Promise<ComputerAgentState> {
    if (this.state.computer.ready && this.state.id) {
      if (input.origin !== this.state.computer.origin || input.gitUrl !== this.state.computer.gitUrl) {
        throw new Error("Workspace is already initialized; the starting files cannot be changed");
      }
      return this.updateComputer({ name: input.name, networkPolicy: input.networkPolicy });
    }

    this.setState({
      ...this.state,
      id: input.id,
      name: input.name.trim(),
      status: "provisioning",
      computer: {
        backend: "shell+container",
        origin: input.origin,
        gitUrl: input.gitUrl,
        networkPolicy: input.networkPolicy,
        ready: false,
      },
      lastActivityAt: Date.now(),
      error: undefined,
    });
    await this.syncCatalog();

    try {
      await this.workspace.fs.mkdir(WORKSPACE_ROOT, { recursive: true });
      if (input.origin === "git") {
        const gitUrl = input.gitUrl?.trim() ?? "";
        if (!gitUrl.startsWith("https://")) {
          throw new Error("Only accepts https:// Git URLs");
        }
        await this.workspace.git.clone({ url: gitUrl, dir: WORKSPACE_ROOT, depth: 1 });
      } else {
        await this.workspace.fs.writeFile(`${WORKSPACE_ROOT}/README.md`, EMPTY_README);
      }

      this.setState({
        ...this.state,
        status: "ready",
        computer: { ...this.state.computer, ready: true },
        lastActivityAt: Date.now(),
        error: undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setState({
        ...this.state,
        status: "error",
        computer: { ...this.state.computer, ready: false },
        lastActivityAt: Date.now(),
        error: message,
      });
    }

    await this.syncCatalog();
    return this.state;
  }

  @callable()
  async updateComputer(input: UpdateComputerInput): Promise<ComputerAgentState> {
    this.requireReady();
    const name = input.name?.trim();
    const networkPolicy = input.networkPolicy;
    this.setState({
      ...this.state,
      name: name || this.state.name,
      computer: {
        ...this.state.computer,
        networkPolicy: networkPolicy ?? this.state.computer.networkPolicy,
      },
      lastActivityAt: Date.now(),
    });
    await this.syncCatalog();
    return this.state;
  }

  @callable()
  async listFiles(path = WORKSPACE_ROOT): Promise<WorkspaceFileEntry[]> {
    const resolved = workspacePath(path);
    try {
      const entries = await this.workspace.fs.readdir(resolved);
      return entries
        .map((entry) => ({
          name: entry.name,
          path: `${entry.parentPath.replace(/\/$/, "")}/${entry.name}`.replace(/\/+/g, "/"),
          kind: entry.isDirectory ? ("directory" as const) : ("file" as const),
          size: entry.size,
        }))
        .sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ENOENT") return [];
      throw error;
    }
  }

  @callable()
  async readFile(path: string): Promise<string> {
    const resolved = workspacePath(path);
    return this.workspace.fs.readFile(resolved, "utf8");
  }

  @callable()
  async writeFile(path: string, content: string): Promise<void> {
    const resolved = workspacePath(path);
    const parent = resolved.slice(0, resolved.lastIndexOf("/")) || WORKSPACE_ROOT;
    await this.workspace.fs.mkdir(parent, { recursive: true });
    await this.workspace.fs.writeFile(resolved, content);
    this.touch();
    await this.syncCatalog();
  }

  @callable()
  async exec(command: string, backend: ExecBackend = "shell"): Promise<ExecResult> {
    const trimmed = command.trim();
    if (!trimmed) {
      return { stdout: "", stderr: "Command cannot be empty", exitCode: 1 };
    }
    if (!isExecBackend(backend)) {
      return { stdout: "", stderr: "Backend must be shell or container", exitCode: 1 };
    }
    if (!this.allowsNetwork(trimmed) && isNetworkCommand(trimmed)) {
      return {
        stdout: "",
        stderr:
          "Network policy is restricted, so outbound commands such as curl are blocked. Switch the policy to Allow installs or Open, then try again.",
        exitCode: 126,
      };
    }

    try {
      const run = await this.workspace.runtime.exec(trimmed, {
        cwd: WORKSPACE_ROOT,
        encoding: "utf8",
        backend,
      });
      try {
        const result = await run.result();
        this.touch();
        await this.syncCatalog();
        return {
          stdout: result.stdout ?? "",
          stderr: result.stderr ?? "",
          exitCode: result.exitCode,
        };
      } finally {
        run[Symbol.dispose]?.();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        stdout: "",
        stderr: message,
        exitCode: 1,
        unavailable: isExecUnavailable(message),
      };
    }
  }

  @callable()
  async runTask(prompt: string): Promise<AgentTask> {
    this.requireReady();
    if (!this.state.computer.ready) {
      throw new Error("Computer is not ready");
    }
    if (isActiveTask(this.state.task?.status)) {
      throw new Error("A task is already running. Wait for it to finish or stop it first.");
    }

    const title = taskTitleFromPrompt(prompt);
    if (!title) {
      throw new Error("Task cannot be empty");
    }

    const task: AgentTask = {
      id: crypto.randomUUID(),
      title,
      status: "queued",
      events: [{ at: Date.now(), kind: "status", text: "Queued" }],
    };
    this.setTask(task);
    await this.syncCatalog();

    if (!resolveGateway(this.env).configured) {
      return this.failTask(missingModelKeyMessage());
    }

    this.taskAbort = new AbortController();
    this.setTask({
      ...task,
      status: "running",
      events: [...task.events, { at: Date.now(), kind: "status", text: "Running" }],
    });

    try {
      const pi = createPiAgent(this.env, {
        tools: wrapComputerTools(this.workspaceTools()),
        systemPrompt: SYSTEM_PROMPT,
        messages: await this.loadPiMessages(),
        sessionId: this.state.id,
      });
      this.piRun = pi;
      this.taskAbort.signal.addEventListener("abort", () => pi.abort());
      pi.subscribe((event) => {
        if (event.type === "tool_execution_start") {
          this.appendTaskEvent("tool", formatToolCall({ toolName: event.toolName, input: event.args }));
        }
        if (event.type === "tool_execution_end") {
          this.appendTaskEvent(
            "tool",
            formatToolResult({
              toolName: event.toolName,
              output: event.isError ? "failed" : event.result,
            }),
          );
        }
      });

      await pi.prompt(prompt);
      await this.savePiMessages(pi.state.messages);

      if (this.taskAbort.signal.aborted) {
        return this.failTask("Stopped");
      }
      if (pi.state.errorMessage) {
        return this.failTask(formatGatewayError(new Error(pi.state.errorMessage), this.env));
      }

      const text = lastAssistantText(pi).trim();
      const completed: AgentTask = {
        ...this.requireTask(),
        status: "completed",
        result: text || "The model did not write a conclusion. See the tool results above.",
        error: undefined,
      };
      if (text) {
        completed.events = [...completed.events, { at: Date.now(), kind: "text" as const, text }].slice(-40);
      }
      this.setTask(completed);
      await this.syncCatalog();
      return completed;
    } catch (error) {
      const aborted = this.taskAbort?.signal.aborted || isAbortError(error);
      const message = aborted ? "Stopped" : formatGatewayError(error, this.env);
      return this.failTask(message);
    } finally {
      this.taskAbort = undefined;
      this.piRun = undefined;
    }
  }

  @callable()
  async stopTask(): Promise<AgentTask | undefined> {
    if (!isActiveTask(this.state.task?.status)) {
      return this.state.task;
    }
    this.taskAbort?.abort();
    this.piRun?.abort();
    if (this.state.task?.status === "queued") {
      return this.failTask("Stopped");
    }
    return this.state.task;
  }

  @callable()
  async purge(): Promise<void> {
    this.taskAbort?.abort();
    this.piRun?.abort();
    await this.destroyContainer();
    await this.ctx.storage.deleteAll();
  }

  private async destroyContainer(): Promise<void> {
    this.containerBackend = undefined;
    this.workspaceInstance = undefined;
    const container = this.ctx.container;
    if (!container) return;
    try {
      await container.destroy();
    } catch (error) {
      if (container.running) throw error;
    }
  }

  private workspaceTools(): ToolSet {
    const tools = createAITools({
      workspace: this.workspace,
      shell: {
        defaultBackend: "shell",
        backends: {
          shell: {
            description:
              "just-bash. Fast cold start. Good for ls, grep, sed, and text. Cannot run npm, node, or python.",
          },
          container: {
            description:
              "Full Linux: node, npm, python, git, real binaries. First start is slower. No outbound network when the policy is restricted.",
          },
        },
      },
    });
    const exec = tools.exec;
    if (exec && typeof exec.execute === "function") {
      const run = exec.execute.bind(exec);
      const agent = this;
      exec.execute = (async function* (input: { command?: string }, options: never) {
        const command = input.command ?? "";
        if (agent.state.computer.networkPolicy === "restricted" && isNetworkCommand(command)) {
          yield {
            command,
            cwd: WORKSPACE_ROOT,
            backend: "shell",
            error: "Network policy is restricted, so outbound commands such as curl are blocked.",
          };
          return;
        }
        const generated = run(input, options);
        if (generated && typeof generated[Symbol.asyncIterator] === "function") {
          for await (const chunk of generated as AsyncIterable<Record<string, unknown>>) {
            yield flattenExecOutput(chunk);
          }
          return;
        }
        yield flattenExecOutput(await generated);
      }) as typeof exec.execute;
    }
    return tools;
  }

  private async loadPiMessages(): Promise<AgentMessage[]> {
    const stored = await this.ctx.storage.get(PI_SESSION_KEY);
    return Array.isArray(stored) ? (stored as AgentMessage[]) : [];
  }

  private async savePiMessages(messages: AgentMessage[]): Promise<void> {
    await this.ctx.storage.put(PI_SESSION_KEY, clipPiSession(messages));
  }

  private requireReady() {
    if (!this.state.id) {
      throw new Error("Agent has no computer yet");
    }
  }

  private requireTask(): AgentTask {
    if (!this.state.task) {
      throw new Error("There is no current task");
    }
    return this.state.task;
  }

  private setTask(task: AgentTask) {
    this.setState({
      ...this.state,
      task,
      lastActivityAt: Date.now(),
    });
  }

  private appendTaskEvent(kind: TaskEventKind, text: string) {
    const task = this.state.task;
    if (!task) return;
    this.setTask({
      ...task,
      events: [...task.events, { at: Date.now(), kind, text }].slice(-40),
    });
  }

  private async failTask(message: string): Promise<AgentTask> {
    const previous = this.state.task;
    const failed: AgentTask = {
      id: previous?.id ?? crypto.randomUUID(),
      title: previous?.title ?? "Task",
      status: "failed",
      events: [...(previous?.events ?? []), { at: Date.now(), kind: "error" as const, text: message }].slice(
        -40,
      ),
      error: message,
    };
    this.setTask(failed);
    await this.syncCatalog();
    return failed;
  }

  private allowsNetwork(command: string): boolean {
    if (this.state.computer.networkPolicy === "restricted") return false;
    return Boolean(command);
  }

  private touch() {
    this.setState({
      ...this.state,
      lastActivityAt: Date.now(),
    });
  }

  private async syncCatalog() {
    if (!this.state.id) return;
    const existing = await getCatalog(this.env).get(this.state.id);
    await getCatalog(this.env).upsert({
      id: this.state.id,
      name: this.state.name,
      status: this.state.status,
      networkPolicy: this.state.computer.networkPolicy,
      lastActivityAt: this.state.lastActivityAt,
      createdAt: existing?.createdAt ?? Date.now(),
    });
  }
}

function isNetworkCommand(command: string): boolean {
  const token = command.split(/\s+/)[0]?.replace(/^.*\//, "") ?? "";
  return token === "curl" || token === "wget";
}

function isExecUnavailable(message: string): boolean {
  return /loader|worker loader|not implemented|experimental|docker|container|colima|fuse/i.test(
    message,
  );
}

export function egressForPolicy(policy: NetworkPolicy): WorkspaceEgressPolicy {
  return policy === "restricted" ? { mode: "none" } : { mode: "direct" };
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || /abort/i.test(error.message));
}

function formatToolCall(call: unknown): string {
  if (!call || typeof call !== "object") return "tool";
  const record = call as { toolName?: string; input?: unknown };
  const name = record.toolName || "tool";
  if (record.input === undefined) return name;
  return `${name} ${clipText(record.input)}`;
}

function formatToolResult(result: unknown): string {
  if (!result || typeof result !== "object") return "result";
  const record = result as { toolName?: string; output?: unknown; result?: unknown };
  const name = record.toolName ? `${record.toolName} result` : "result";
  const payload = record.output ?? record.result ?? result;
  return `${name} ${clipText(payload)}`;
}

export function flattenExecOutput<T extends Record<string, unknown>>(chunk: T): T & { output?: string } {
  if (typeof chunk.error === "string") return chunk;
  const stdout = typeof chunk.stdout === "string" ? chunk.stdout : "";
  const stderr = typeof chunk.stderr === "string" ? chunk.stderr : "";
  const output = [stdout, stderr].filter((part) => part.trim()).join("\n");
  return output ? { ...chunk, output } : chunk;
}

function clipText(value: unknown, max = 240): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
