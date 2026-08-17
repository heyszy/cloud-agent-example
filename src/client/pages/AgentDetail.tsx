import { useAgent } from "agents/react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  WORKSPACE_ROOT,
  isActiveTask,
  type ComputerAgentState,
  type ExecBackend,
  type ExecResult,
  type NetworkPolicy,
  type WorkspaceFileEntry,
} from "../../shared/types";
import { deleteAgent, formatBytes, policyLabel, statusLabel, taskStatusLabel, updateAgent } from "../api";

export function AgentDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<ComputerAgentState | null>(null);
  const [identified, setIdentified] = useState(false);
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [cwd, setCwd] = useState(WORKSPACE_ROOT);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [command, setCommand] = useState("ls");
  const [execBackend, setExecBackend] = useState<ExecBackend>("shell");
  const [execResult, setExecResult] = useState<ExecResult | null>(null);
  const [name, setName] = useState("");
  const [networkPolicy, setNetworkPolicy] = useState<NetworkPolicy>("restricted");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [prompt, setPrompt] = useState("");

  const agent = useAgent<ComputerAgentState>({
    agent: "ComputerAgent",
    name: id,
    onStateUpdate: (next) => setState(next),
    onIdentity: () => setIdentified(true),
    onClose: () => setIdentified(false),
    onError: () => setIdentified(false),
  });

  useEffect(() => {
    if (state) {
      setName(state.name);
      setNetworkPolicy(state.computer.networkPolicy);
    }
  }, [state]);

  useEffect(() => {
    if (!identified || !state?.computer.ready) return;
    let cancelled = false;
    agent.stub
      .listFiles(cwd)
      .then((entries: WorkspaceFileEntry[]) => {
        if (!cancelled) setFiles(entries);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [agent.stub, cwd, identified, state?.computer.ready, state?.lastActivityAt]);

  const crumbs = useMemo(() => {
    const parts = cwd.replace(/^\//, "").split("/").filter(Boolean);
    return parts.map((part, index) => ({
      label: part,
      path: `/${parts.slice(0, index + 1).join("/")}`,
    }));
  }, [cwd]);

  const taskActive = isActiveTask(state?.task?.status);

  async function openEntry(entry: WorkspaceFileEntry) {
    setError(null);
    if (entry.kind === "directory") {
      setCwd(entry.path);
      setSelected(null);
      return;
    }
    const content = await agent.stub.readFile(entry.path);
    setSelected(entry.path);
    setDraft(content);
  }

  async function saveFile(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError(null);
    try {
      await agent.stub.writeFile(selected, draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runCommand(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await agent.stub.exec(command, execBackend);
      setExecResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveComputer(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updateAgent(id, { name, networkPolicy });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendTask(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await agent.stub.runTask(prompt);
      setPrompt("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function stopTask() {
    setBusy(true);
    setError(null);
    try {
      await agent.stub.stopTask();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    setBusy(true);
    setError(null);
    try {
      await deleteAgent(id);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <section className="page">
      <div className="detail-head">
        <div className="identity">
          <span
            className={`lamp ${identified ? "on" : ""} ${taskActive ? "busy" : ""}`}
            aria-hidden="true"
          />
          <div>
            <h2>{state?.name || "Untitled agent"}</h2>
            <div className="lamp-label">{identified ? "Connected" : "Connecting"}</div>
          </div>
        </div>
        <Link className="btn secondary" to="/">
          All agents
        </Link>
      </div>

      {state?.status === "provisioning" ? (
        <p className="lede">
          The computer is still preparing. An empty workspace is usually quick; cloning a repo waits on the network.
        </p>
      ) : null}
      {state?.error ? <p className="flash">{state.error}</p> : null}
      {error ? <p className="flash">{error}</p> : null}

      <div className="panel task-panel">
        <h3>Task</h3>
        <form className="form" onSubmit={sendTask}>
          <label className="field">
            <span>Give the agent a task</span>
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Write hello.txt in the workspace with the text hello"
              rows={3}
            />
          </label>
          <div className="actions">
            <button
              className="btn"
              type="submit"
              disabled={busy || !identified || !state?.computer.ready || taskActive}
            >
              Send task
            </button>
            <button
              className="btn secondary"
              type="button"
              onClick={() => void stopTask()}
              disabled={!taskActive}
            >
              Stop
            </button>
          </div>
        </form>
        {state?.task ? (
          <div className="task-follow">
            <div className={`status ${state.task.status}`}>{taskStatusLabel(state.task.status)}</div>
            <ol className="task-log">
              {state.task.events.map((event, index) => (
                <li key={`${event.at}-${index}`} className={event.kind}>
                  <span>{event.kind === "tool" ? "tool" : event.kind === "error" ? "error" : ""}</span>
                  {event.text}
                </li>
              ))}
            </ol>
            {state.task.error ? <pre className="task-error">{state.task.error}</pre> : null}
            {state.task.result ? <p className="task-result">{state.task.result}</p> : null}
          </div>
        ) : (
          <p className="hint">
            After the computer is ready, send a task. The agent uses the model and this machine to change /workspace.
          </p>
        )}
      </div>

      <div className="grid">
        <aside className="panel">
          <h3>Computer</h3>
          <dl className="meta">
            <div>
              <dt>Status</dt>
              <dd className={`status ${state?.status ?? ""}`}>{state ? statusLabel(state.status) : "—"}</dd>
            </div>
            <div>
              <dt>Runtime</dt>
              <dd>Platform model · {state?.gateway?.api === "responses" ? "Responses" : "Chat Completions"}</dd>
            </div>
            <div>
              <dt>Gateway</dt>
              <dd>{state?.gateway?.baseUrl || "—"}</dd>
            </div>
            <div>
              <dt>Model</dt>
              <dd>{state?.gateway?.modelId || "—"}</dd>
            </div>
            <div>
              <dt>API key</dt>
              <dd>{state?.gateway?.configured ? "Configured" : "Not configured"}</dd>
            </div>
            <div>
              <dt>Backends</dt>
              <dd>Worker Shell + Container</dd>
            </div>
            <div>
              <dt>Started from</dt>
              <dd>{state?.computer.origin === "git" ? state.computer.gitUrl : "Empty workspace"}</dd>
            </div>
          </dl>
          <form className="form" onSubmit={saveComputer}>
            <label className="field">
              <span>Name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="field">
              <span>Network policy</span>
              <select
                value={networkPolicy}
                onChange={(event) => setNetworkPolicy(event.target.value as NetworkPolicy)}
              >
                <option value="restricted">{policyLabel("restricted")}</option>
                <option value="open">{policyLabel("open")}</option>
              </select>
            </label>
            <button className="btn secondary" type="submit" disabled={busy || !state?.computer.ready}>
              Save computer
            </button>
          </form>
          <div className="danger-zone">
            {confirmDelete ? (
              <div className="confirm">
                <span>This removes the workspace and cannot be undone.</span>
                <div className="actions">
                  <button className="btn danger" type="button" onClick={onDelete} disabled={busy}>
                    Delete agent
                  </button>
                  <button className="btn secondary" type="button" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button className="btn danger" type="button" onClick={() => setConfirmDelete(true)}>
                Delete agent
              </button>
            )}
          </div>
        </aside>

        <div className="panel well">
          <h3>Workspace</h3>
          <div className="crumb">
            {crumbs.map((crumb, index) => (
              <span key={crumb.path} className="crumb-item">
                {index > 0 ? <span className="crumb-sep">/</span> : null}
                <button type="button" onClick={() => setCwd(crumb.path)}>
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>
          {files.length === 0 ? <p className="hint">This folder is empty.</p> : null}
          <ul className="file-list">
            {files.map((entry) => (
              <li key={entry.path}>
                <button
                  type="button"
                  className={selected === entry.path ? "active" : ""}
                  onClick={() => void openEntry(entry)}
                >
                  <span>{entry.kind === "directory" ? `${entry.name}/` : entry.name}</span>
                  <span>{entry.kind === "file" ? formatBytes(entry.size) : ""}</span>
                </button>
              </li>
            ))}
          </ul>

          {selected ? (
            <form className="file-form" onSubmit={saveFile}>
              <label className="field">
                <span>{selected}</span>
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
              </label>
              <button className="btn secondary" type="submit" disabled={busy}>
                Save file
              </button>
            </form>
          ) : null}

          <form className="inline-form command-form" onSubmit={runCommand}>
            <select
              value={execBackend}
              onChange={(event) => setExecBackend(event.target.value as ExecBackend)}
              aria-label="Execution backend"
            >
              <option value="shell">Shell</option>
              <option value="container">Container</option>
            </select>
            <input
              value={command}
              onChange={(event) => setCommand(event.target.value)}
              placeholder={execBackend === "container" ? "node -v" : "ls"}
              aria-label="Command"
              spellCheck={false}
            />
            <button className="btn" type="submit" disabled={busy || !identified}>
              Run
            </button>
          </form>
          {execResult ? (
            <pre className="term">
              {execResult.unavailable ? "This environment cannot run commands. Files are still available.\n" : ""}
              {execResult.stdout}
              {execResult.stderr ? `\n${execResult.stderr}` : ""}
              {`\nexit ${execResult.exitCode}`}
            </pre>
          ) : null}
        </div>
      </div>
    </section>
  );
}
