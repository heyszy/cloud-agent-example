# Contributing

Issues and PRs may be in English or Chinese.

## Local setup

You need Node.js 22, npm, and Docker Desktop or Colima.

```sh
cp .dev.vars.example .dev.vars
npm install
npm run types
npm run dev
```

Edit `.dev.vars` and set `API_KEY`, `MODEL_BASE_URL`, and `MODEL_ID`. Do not put the key in the page or commit it.

## Before a PR

```sh
npm test
npm run check
```

`npm run check` needs generated `env.d.ts`. Run `npm run types` first if that file is missing or stale.

## Scope

This is a research example, not a production SaaS. Do not add multi-tenant auth unless that is the issue.
