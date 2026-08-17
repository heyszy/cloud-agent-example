import { DurableObject } from "cloudflare:workers";
import { CATALOG_NAME, type AgentStatus, type CatalogAgent, type NetworkPolicy } from "./shared/types";

export function getCatalog(env: Env) {
  return env.Catalog.getByName(CATALOG_NAME);
}

export class Catalog extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          status TEXT NOT NULL,
          network_policy TEXT NOT NULL,
          last_activity_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
    });
  }

  async list(): Promise<CatalogAgent[]> {
    const rows = this.ctx.storage.sql
      .exec<{
        id: string;
        name: string;
        status: AgentStatus;
        network_policy: NetworkPolicy;
        last_activity_at: number;
        created_at: number;
      }>(
        `SELECT id, name, status, network_policy, last_activity_at, created_at
         FROM agents
         ORDER BY last_activity_at DESC`,
      )
      .toArray();

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      networkPolicy: row.network_policy,
      lastActivityAt: row.last_activity_at,
      createdAt: row.created_at,
    }));
  }

  async get(id: string): Promise<CatalogAgent | null> {
    const row = this.ctx.storage.sql
      .exec<{
        id: string;
        name: string;
        status: AgentStatus;
        network_policy: NetworkPolicy;
        last_activity_at: number;
        created_at: number;
      }>(
        `SELECT id, name, status, network_policy, last_activity_at, created_at
         FROM agents
         WHERE id = ?`,
        id,
      )
      .toArray()[0];

    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      networkPolicy: row.network_policy,
      lastActivityAt: row.last_activity_at,
      createdAt: row.created_at,
    };
  }

  async upsert(agent: CatalogAgent): Promise<void> {
    this.ctx.storage.sql.exec(
      `INSERT INTO agents (id, name, status, network_policy, last_activity_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         status = excluded.status,
         network_policy = excluded.network_policy,
         last_activity_at = excluded.last_activity_at`,
      agent.id,
      agent.name,
      agent.status,
      agent.networkPolicy,
      agent.lastActivityAt,
      agent.createdAt,
    );
  }

  async remove(id: string): Promise<boolean> {
    this.ctx.storage.sql.exec(`DELETE FROM agents WHERE id = ?`, id);
    return true;
  }
}
