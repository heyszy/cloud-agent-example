import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { CatalogAgent } from "../../shared/types";
import { formatTime, listAgents, policyLabel, statusLabel } from "../api";

export function AgentList() {
  const [agents, setAgents] = useState<CatalogAgent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listAgents()
      .then((rows) => {
        if (!cancelled) setAgents(rows);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Fleet</p>
          <h2>Agents</h2>
          <p className="lede">Create an agent and attach a computer. Files stay on that machine.</p>
        </div>
        <Link className="btn" to="/new">
          New agent
        </Link>
      </div>
      {error ? <p className="flash">{error}</p> : null}
      {agents === null && !error ? (
        <ul className="rack" aria-busy="true" aria-label="Loading agents">
          <li className="blade ghost" />
          <li className="blade ghost" />
          <li className="blade ghost" />
        </ul>
      ) : null}
      {agents?.length === 0 ? (
        <div className="empty">
          <span className="mark" aria-hidden="true">
            <span className="mark-outer" />
            <span className="mark-inner" />
          </span>
          <h3>No agents yet</h3>
          <p>Create one to attach a computer. The workspace will persist on that machine.</p>
          <Link className="btn" to="/new">
            New agent
          </Link>
        </div>
      ) : null}
      {agents && agents.length > 0 ? (
        <ul className="rack">
          {agents.map((agent) => (
            <li key={agent.id}>
              <Link className="blade" to={`/agents/${agent.id}`}>
                <span className={`led ${agent.status}`} aria-hidden="true" />
                <span className="blade-copy">
                  <span className="blade-name">{agent.name}</span>
                  <span className={`status ${agent.status}`}>{statusLabel(agent.status)}</span>
                </span>
                <span className="chip">{policyLabel(agent.networkPolicy)}</span>
                <time className="blade-time">{formatTime(agent.lastActivityAt)}</time>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
