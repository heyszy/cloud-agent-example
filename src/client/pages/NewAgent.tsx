import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import type { NetworkPolicy, WorkspaceOrigin } from "../../shared/types";
import { createAgent } from "../api";

export function NewAgent() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState<WorkspaceOrigin>("empty");
  const [gitUrl, setGitUrl] = useState("");
  const [networkPolicy, setNetworkPolicy] = useState<NetworkPolicy>("restricted");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const created = await createAgent({
        name,
        origin,
        gitUrl: origin === "git" ? gitUrl : undefined,
        networkPolicy,
      });
      navigate(`/agents/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(false);
    }
  }

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            <Link className="quiet-link" to="/">
              All agents
            </Link>
          </p>
          <h2>New agent</h2>
          <p className="lede">Name the agent, then choose whether the computer starts empty or clones a Git repo.</p>
        </div>
      </div>
      <form className="form panel compose" onSubmit={onSubmit}>
        <label className="field">
          <span>Name</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Docs sorter"
            required
            autoFocus
          />
        </label>

        <fieldset className="field bare">
          <legend className="legend">Starting files</legend>
          <div className="choices">
            <label className="choice">
              <input
                type="radio"
                name="origin"
                checked={origin === "empty"}
                onChange={() => setOrigin("empty")}
              />
              <span className="choice-copy">
                Empty workspace
                <small>The computer starts with a short README. Add files later.</small>
              </span>
            </label>
            <label className="choice">
              <input
                type="radio"
                name="origin"
                checked={origin === "git"}
                onChange={() => setOrigin("git")}
              />
              <span className="choice-copy">
                Git repository
                <small>Clone a public https repository into the workspace.</small>
              </span>
            </label>
          </div>
        </fieldset>

        {origin === "git" ? (
          <label className="field">
            <span>Git URL</span>
            <input
              type="url"
              value={gitUrl}
              onChange={(event) => setGitUrl(event.target.value)}
              placeholder="https://github.com/example/repo.git"
              required
            />
          </label>
        ) : null}

        <fieldset className="field bare">
          <legend className="legend">Network policy</legend>
          <div className="choices">
            <PolicyChoice
              value="restricted"
              current={networkPolicy}
              onChange={setNetworkPolicy}
              title="Restricted"
              detail="No requests to external hosts. The container has no outbound network."
            />
            <PolicyChoice
              value="open"
              current={networkPolicy}
              onChange={setNetworkPolicy}
              title="Open"
              detail="The container has outbound network. The shell can use curl. There is no domain allowlist."
            />
          </div>
        </fieldset>

        {error ? <p className="flash">{error}</p> : null}
        <div className="actions">
          <button className="btn" type="submit" disabled={pending}>
            {pending ? "Creating" : "Create agent"}
          </button>
          <Link className="btn secondary" to="/">
            Cancel
          </Link>
        </div>
      </form>
    </section>
  );
}

function PolicyChoice({
  value,
  current,
  onChange,
  title,
  detail,
}: {
  value: NetworkPolicy;
  current: NetworkPolicy;
  onChange: (value: NetworkPolicy) => void;
  title: string;
  detail: string;
}) {
  return (
    <label className="choice">
      <input type="radio" name="policy" checked={current === value} onChange={() => onChange(value)} />
      <span className="choice-copy">
        {title}
        <small>{detail}</small>
      </span>
    </label>
  );
}
