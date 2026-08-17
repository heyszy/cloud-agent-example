# Cloud Agent

[English](./README.md)

**不要部署到公网。** 没有身份认证。公开 URL 等于远程命令执行，并会消耗模型额度。详见 [SECURITY.md](./SECURITY.md)。

一个运行在 Cloudflare 上的实验性 Agent 群示例。使用 Pi Agent Core 作为 harness，为每个 Agent 连接一台 Cloudflare Computer，并提供持久工作区、文件操作、命令执行和任务运行能力。

当前项目仅适合本地研究、二次开发和受控部署，并非具备多租户安全边界的生产 SaaS。

## 能做什么

- 创建和管理 Agent
- 为 Agent 连接 Cloudflare Computer
- 在 Agent 自己的持久工作区中浏览、读取和写入文件
- 通过 Worker Shell 执行简单文本命令
- 通过 Container 执行 `node`、`npm`、`python` 等需要真实 Linux 文件系统的命令
- 使用 Pi Agent Core 在 Durable Object 中运行任务循环，并通过工具读写工作区、执行命令
- 使用兼容 OpenAI 接口的模型网关调用模型

## 工作方式

```text
浏览器
  │
  ▼
Cloudflare Worker + Durable Object
  ├── Pi Agent Core：任务循环和工具编排（运行在 Durable Object 里）
  ├── Worker Shell：轻量、受限的文本命令
  ├── Container：需要真实 Linux 文件系统的命令（node / npm / python / git）
  └── Workspace：每个 Agent 的持久工作区，由 Cloudflare Computer 提供
```

任务循环由 Pi Agent Core（`@earendil-works/pi-agent-core`）和模型适配层（`@earendil-works/pi-ai`）在 Durable Object 里执行。Container 镜像里是 Cloudflare Computer 的 `computerd`，用来执行需要真实文件系统的命令。Agent 状态由 Durable Object 保存，工作区由 Computer 提供。`API_KEY` 只从 Worker Secret 或本地 `.dev.vars` 读取；`MODEL_BASE_URL` 和 `MODEL_ID` 需自行配置，仓库不提供默认值。

## 本地运行

要求：Node.js 22、npm，以及 Docker Desktop 或 Colima。远程部署还需要支持 Cloudflare Containers 的 Cloudflare 账户计划。

```sh
npm install
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars，填入 API_KEY、MODEL_BASE_URL、MODEL_ID
npm run types
npm run dev
```

本地开发默认把 `DOCKER_HOST` 指向 Colima：

```sh
colima start
docker info
```

使用 Docker Desktop 时，可以先设置 `DOCKER_HOST=unix:///var/run/docker.sock`。没有配齐 `API_KEY`、`MODEL_BASE_URL` 和 `MODEL_ID` 时，Agent 创建、连接和文件操作仍可用，但模型任务会失败。没有 Docker 或 Colima 时，Worker Shell 仍可用，Container 命令会失败。

`MODEL_BASE_URL` 填服务根地址，不要带 `/chat/completions` 或 `/responses`。`MODEL_API=chat` 使用 Chat Completions，`MODEL_API=responses` 使用 Responses。项目不内置默认网关或模型，必须自行填写。

## 远程部署

项目包含 Worker、Durable Object 和 Container 配置。部署前请先确认 Cloudflare 账户已启用所需的 Containers 能力，并了解计算、存储和模型调用费用。

```sh
npm run build
npx wrangler deploy --config dist/cloud_agent/wrangler.json
npx wrangler secret put API_KEY
# 再设置 MODEL_BASE_URL 和 MODEL_ID，不要依赖仓库里的默认值
```

`npx wrangler deploy` 会发布一个任何人都能访问的 `*.workers.dev` 地址。访问者可以执行命令，并消耗你放在 Worker Secret 里的 `API_KEY`。

这是参考部署流程。部署到公网前必须补充身份认证、租户隔离、配额、审计和资源清理策略。

## 当前限制

- 没有用户身份认证，当前 owner 固定为本地开发值 `dev`
- 没有多租户隔离、计费、配额或速率限制
- Container 镜像和运行时不可由用户自定义
- Agent 删除后不提供恢复
- 依赖 Cloudflare Computer Preview 能力，平台 API 变更可能需要适配
- 默认示例面向单用户或受控环境，不能直接作为公网生产服务

## 项目结构

```text
src/worker.ts           Worker 入口和 HTTP API
src/computer-agent.ts   Durable Object、Computer 和任务控制
src/catalog.ts          Agent 目录（Durable Object）
src/pi.ts               Pi Agent Core / pi-ai 适配层
src/model.ts            模型网关配置
src/client/             React 控制面
src/shared/types.ts     前后端共享类型
test/                   Worker 隔离、模型和 Pi 验证测试
Dockerfile              Computer Container 镜像（computerd、Node、Python、Git）
wrangler.jsonc          Cloudflare Worker、DO 和 Container 配置
```

## 许可证

本项目使用 MIT License，详见 [LICENSE](./LICENSE)。
