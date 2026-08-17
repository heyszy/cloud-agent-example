# Cloud Agent

[中文文档](./README.zh-CN.md)

**Do not deploy this to the public internet.** There is no auth. A public URL is remote command execution plus model spend. See [SECURITY.md](./SECURITY.md).

An experimental fleet of agents on Cloudflare. It uses Pi Agent Core as the harness, attaches a Cloudflare Computer to each agent, and provides a persistent workspace, file operations, command execution, and task runs.

This project is for local research, further development, and controlled deploys. It is not a multi-tenant production SaaS with a real security boundary.

## What it can do

- Create and manage agents
- Attach a Cloudflare Computer to each agent
- Browse, read, and write files in that agent's persistent workspace
- Run simple text commands through Worker Shell
- Run commands that need a real Linux filesystem (`node`, `npm`, `python`, and the like) in a Container
- Run the task loop with Pi Agent Core in a Durable Object, and use tools to read, write, and exec in the workspace
- Call models through an OpenAI-compatible gateway

## How it works

```text
Browser
  │
  ▼
Cloudflare Worker + Durable Object
  ├── Pi Agent Core: task loop and tool orchestration (runs in the Durable Object)
  ├── Worker Shell: light, restricted text commands
  ├── Container: commands that need a real Linux filesystem (node / npm / python / git)
  └── Workspace: each agent's persistent workspace, provided by Cloudflare Computer
```

The task loop runs in the Durable Object via Pi Agent Core (`@earendil-works/pi-agent-core`) and the model adapter (`@earendil-works/pi-ai`). The Container image runs Cloudflare Computer's `computerd`, which executes commands that need a real filesystem. Agent state lives in the Durable Object; the workspace comes from Computer. `API_KEY` is read only from a Worker Secret or local `.dev.vars`. You must set `MODEL_BASE_URL` and `MODEL_ID` yourself; this repo does not ship defaults.

## Local development

You need Node.js 22, npm, and Docker Desktop or Colima. Remote deploys also need a Cloudflare plan that supports Cloudflare Containers.

```sh
npm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars and set API_KEY, MODEL_BASE_URL, and MODEL_ID
npm run types
npm run dev
```

Local development points `DOCKER_HOST` at Colima by default:

```sh
colima start
docker info
```

With Docker Desktop, set `DOCKER_HOST=unix:///var/run/docker.sock` first. If `API_KEY`, `MODEL_BASE_URL`, and `MODEL_ID` are not all set, you can still create agents, connect, and work with files, but model tasks will fail. Without Docker or Colima, Worker Shell still works; Container commands fail.

Set `MODEL_BASE_URL` to the service root. Do not include `/chat/completions` or `/responses`. `MODEL_API=chat` uses Chat Completions; `MODEL_API=responses` uses Responses. The project does not ship a default gateway or model. You have to fill them in.

## Remote deploy

The repo includes Worker, Durable Object, and Container config. Before you deploy, confirm the Cloudflare account has the Containers capability you need, and understand compute, storage, and model-call costs.

```sh
npm run build
npx wrangler deploy --config dist/cloud_agent/wrangler.json
npx wrangler secret put API_KEY
# Then set MODEL_BASE_URL and MODEL_ID. Do not rely on defaults in the repo.
```

That `npx wrangler deploy` publishes a public `*.workers.dev` URL. Anyone who can hit it can exec and spend the Worker Secret `API_KEY`.

This is a reference deploy flow. Before you put it on the public internet, add authentication, tenant isolation, quotas, audit, and resource cleanup.

## Current limits

- There is no user authentication. The owner is the local-dev value `dev`
- There is no multi-tenant isolation, billing, quota, or rate limiting
- Users cannot customize the Container image or runtime
- Deleting an agent is not recoverable
- This depends on Cloudflare Computer Preview. Platform API changes may require updates
- The default example is for a single user or a controlled environment. Do not treat it as a public production service

## Project layout

```text
src/worker.ts           Worker entry and HTTP API
src/computer-agent.ts   Durable Object, Computer, and task control
src/catalog.ts          Agent catalog (Durable Object)
src/pi.ts               Pi Agent Core / pi-ai adapter
src/model.ts            Model gateway config
src/client/             React control plane
src/shared/types.ts     Shared frontend/backend types
test/                   Worker isolation, model, and Pi checks
Dockerfile              Computer Container image (computerd, Node, Python, Git)
wrangler.jsonc          Cloudflare Worker, Durable Object, and Container config
```

## License

This project is under the MIT License. See [LICENSE](./LICENSE).
