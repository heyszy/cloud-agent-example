# Security

This repo is an unauthenticated research example. Do not deploy it to the public internet. Use it for local research or controlled environments only.

## What a reachable Worker can do

There is no user authentication. Anyone who can reach the Worker can:

- Create and delete agents
- Read and write workspace files
- Exec in Worker Shell and the Container
- Call `runTask`, which spends the operator's `API_KEY`

`wrangler.jsonc` sets `workers_dev: true`. `npx wrangler deploy` publishes a public `*.workers.dev` URL.

## Reporting

Once this repo is on GitHub, use private vulnerability reporting (a Security advisory). Do not file a public issue for anything that would let a stranger take over a deployed instance or spend someone else's model key.
