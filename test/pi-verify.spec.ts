/// <reference types="@cloudflare/vitest-pool-workers/types" />

import { env } from "cloudflare:test";
import { getAgentByName } from "agents";
import { describe, expect, it } from "vitest";
import { type ComputerAgent } from "../src/computer-agent";
import {
  assistantText,
  clipPiSession,
  createPiAgent,
  createPlatformPi,
  createWorkspacePiTools,
  wrapComputerTools,
} from "../src/pi";

describe("pi verification", () => {
  it("instantiates the Pi agent inside the Worker", () => {
    const { model, gateway } = createPlatformPi({
      ...env,
      API_KEY: env.API_KEY || "test-key",
      MODEL_BASE_URL: env.MODEL_BASE_URL || "https://example.com/v1",
      MODEL_ID: env.MODEL_ID || "test-model",
    });
    const agent = createPiAgent({
      ...env,
      API_KEY: env.API_KEY || "test-key",
      MODEL_BASE_URL: env.MODEL_BASE_URL || "https://example.com/v1",
      MODEL_ID: env.MODEL_ID || "test-model",
    });
    expect(model.provider).toBe("platform");
    expect(model.id).toBe(gateway.modelId);
    expect(agent.state.model.id).toBe(model.id);
    expect(agent.state.messages).toEqual([]);
  });

  it.skipIf(!env.API_KEY?.trim() || !env.MODEL_BASE_URL?.trim() || !env.MODEL_ID?.trim())("streams hello through the platform gateway", { timeout: 90_000 }, async () => {

    const agent = createPiAgent(env);
    let streamed = "";
    agent.subscribe((event) => {
      if (
        event.type === "message_update" &&
        event.assistantMessageEvent.type === "text_delta"
      ) {
        streamed += event.assistantMessageEvent.delta;
      }
    });

    await agent.prompt("Say hi. Reply with only the word hello.");

    const text = streamed || assistantText(agent);
    expect(agent.state.errorMessage ?? "").toBe("");
    expect(text.length).toBeGreaterThan(0);
    expect(text).toMatch(/hello|hi/i);
  });

  it("reads README and writes a file that survives a refresh", async () => {
    const computer = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "pi-verify");
    await computer.provision({
      id: "pi-verify",
      name: "Pi verify",
      origin: "empty",
      networkPolicy: "restricted",
    });

    const [read, write] = createWorkspacePiTools({
      readFile: (path) => computer.readFile(path),
      writeFile: (path, content) => computer.writeFile(path, content),
    });

    const readme = await read.execute("read-1", { path: "/workspace/README.md" });
    const readmeText = readme.content.map((block) => ("text" in block ? block.text : "")).join("");
    expect(readmeText).toContain("Workspace");

    await write.execute("write-1", {
      path: "/workspace/pi-verify.txt",
      content: "pi-ok",
    });

    const refreshed = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "pi-verify");
    expect(await refreshed.readFile("/workspace/pi-verify.txt")).toBe("pi-ok");
  });

  it("wraps Computer tools and rejects paths outside /workspace", async () => {
    const tools = wrapComputerTools({
      read: {
        description: "Read a file",
        execute: async () => ({ content: "ok" }),
      },
      write: {
        description: "Write a file",
        execute: async () => ({ ok: true }),
      },
      exec: {
        description: "Run a command",
        execute: async () => ({ output: "ok" }),
      },
    });
    expect(tools.map((tool) => tool.name).sort()).toEqual(["exec", "read", "write"]);
    await expect(
      tools.find((tool) => tool.name === "read")!.execute("x", { path: "/etc/passwd" }),
    ).rejects.toThrow("/workspace");
    const written = await tools.find((tool) => tool.name === "write")!.execute("w", {
      path: "/workspace/ok.txt",
      content: "ok",
    });
    expect(written.content[0]).toMatchObject({ type: "text", text: '{"ok":true}' });
  });

  it.skipIf(!env.API_KEY?.trim() || !env.MODEL_BASE_URL?.trim() || !env.MODEL_ID?.trim())("runs a task through Pi and writes a workspace file", { timeout: 90_000 }, async () => {
    const computer = await getAgentByName<Env, ComputerAgent>(env.ComputerAgent, "pi-runtask");
    await computer.provision({
      id: "pi-runtask",
      name: "Pi task",
      origin: "empty",
      networkPolicy: "restricted",
    });
    const task = await computer.runTask(
      "Write /workspace/pi-hello.txt with only the text hello. Then reply done. Do nothing else.",
    );
    expect(task.status).toBe("completed");
    expect(await computer.readFile("/workspace/pi-hello.txt")).toMatch(/hello/i);
  });

  it("keeps only the recent session tail", () => {
    const messages = Array.from({ length: 100 }, (_, index) => ({
      role: "user" as const,
      content: `m${index}`,
      timestamp: index,
    }));
    const clipped = clipPiSession(messages);
    expect(clipped).toHaveLength(80);
    expect(clipped[0]).toMatchObject({ content: "m20" });
  });
});
