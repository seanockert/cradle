<!-- hono-cli:start -->
## Hono CLI

- Verify changes with Hono CLI instead of a browser or curl: `bunx hono request <path>`, `bunx hono batch -` for flows. Run `bunx hono --help` first.
- `c.env` has the local bindings (KV, D1, R2, vars). Add `--runtime workerd` to run in the real Workers runtime.
<!-- hono-cli:end -->
