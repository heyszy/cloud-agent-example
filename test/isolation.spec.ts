/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env, SELF } from "cloudflare:test";
import { getAgentByName } from "agents";
import { describe, expect, it } from "vitest";
import { egressForPolicy, flattenExecOutput, type ComputerAgent } from "../src/computer-agent";

describe("control plane", () => {
  it("creates an agent immediately and lists it", async () => {
    const created = await SELF.fetch("http://cloud-agent.test/api/agents", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Docs sorter",
        origin: "empty",
        networkPolicy: "restricted",
      }),
    });
    expect(created.status).toBe(201);
    const body = (await created.json()) as { id: string; status: string };
    expect(body.id).toMatch(/[0-9a-f-]{36}/);
    expect(body.status).toBe("provisioning");

    const listed = await SELF.fetch("http://cloud-agent.test/api/agents");
    const data = (await listed.json()) as { agents: Array<{ id: string; name: string }> };
    expect(data.agents.some((agent) => agent.id === body.id && agent.name === "Docs sorter")).toBe(true);
  });
});

describe("exec output", () => {
  it("surfaces python version from stderr so the model is not staring at an empty stdout", () => {
    expect(
      flattenExecOutput({
        command: "python3 --version",
        stdout: "",
        stderr: "Python 3.13.5",
        exitCode: 0,
      }),
    ).toMatchObject({ output: "Python 3.13.5" });
  });
});

describe("delete", () => {
  it("purges an agent that never started a container", async () => {
    const agent = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "agent-purge");
    await agent.provision({
      id: "agent-purge",
      name: "To delete",
      origin: "empty",
      networkPolicy: "restricted",
    });
    await agent.purge();
    const files = await agent.listFiles("/workspace");
    expect(files).toEqual([]);
  });
});

describe("container egress", () => {
  it("turns the container's internet off under the restricted policy", () => {
    expect(egressForPolicy("restricted")).toEqual({ mode: "none" });
    expect(egressForPolicy("open")).toEqual({ mode: "direct" });
  });
});

describe("workspace isolation", () => {
  it("keeps two agents' files apart and persists after another write", async () => {
    const first = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "agent-a");
    await first.provision({
      id: "agent-a",
      name: "A",
      origin: "empty",
      networkPolicy: "restricted",
    });
    await first.writeFile("/workspace/secret.txt", "from-a");

    const second = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "agent-b");
    await second.provision({
      id: "agent-b",
      name: "B",
      origin: "empty",
      networkPolicy: "restricted",
    });
    const bFiles = await second.listFiles("/workspace");
    expect(bFiles.some((file) => file.name === "secret.txt")).toBe(false);

    const aFiles = await first.listFiles("/workspace");
    expect(aFiles.some((file) => file.name === "secret.txt")).toBe(true);
    expect(await first.readFile("/workspace/secret.txt")).toBe("from-a");

    await first.writeFile("/workspace/secret.txt", "still-a");
    expect(await first.readFile("/workspace/secret.txt")).toBe("still-a");
    expect(await second.readFile("/workspace/README.md")).toContain("empty");
  });

  it("blocks curl under the restricted policy", async () => {
    const agent = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "agent-restricted");
    await agent.provision({
      id: "agent-restricted",
      name: "Restricted",
      origin: "empty",
      networkPolicy: "restricted",
    });
    const blocked = await agent.exec("curl https://example.com");
    expect(blocked.exitCode).toBe(126);
    expect(blocked.stderr).toContain("restricted");
  });
});

describe("tasks", () => {
  it.skipIf(Boolean(env.API_KEY?.trim() && env.MODEL_BASE_URL?.trim() && env.MODEL_ID?.trim()))("fails a task when the platform model key is missing", async () => {
    const agent = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "agent-task-nokey");
    await agent.provision({
      id: "agent-task-nokey",
      name: "No key",
      origin: "empty",
      networkPolicy: "restricted",
    });
    const task = await agent.runTask("Write hello.txt in the workspace with the text hello");
    expect(task.status).toBe("failed");
    expect(task.error ?? "").toMatch(/API_KEY/);
  });
});
