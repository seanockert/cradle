import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import * as core from './core'
import { handleGithub } from './github'
import { findUser, mcpKey } from './secret'
import { handleMcp } from './mcp'
import { home, web } from './web'

const app = new Hono<{ Bindings: Env }>()

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse()
  const { status, error } = core.errorInfo(err)
  return c.json({ error }, status)
})

app.get('/', (c) => c.html(home()))

// user: the caller's name. Unset for TOKEN.
type App = { Bindings: Env; Variables: { user?: string } }

const api = new Hono<App>()

api.use(async (c, next) => {
  const u = await findUser(c.env, c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1])
  if (!u) return c.json({ error: 'bad or missing token' }, 401, { 'www-authenticate': 'Bearer' })
  c.set('user', u.name)
  return next()
})

api.get('/projects', async (c) => c.json(await core.listProjects(c.env.DB)))

api.get('/repos/:repo', async (c) => c.json(await core.projectForRepo(c.env.DB, c.req.param('repo'))))

api.get('/projects/:key', async (c) => c.json(await core.getProject(c.env.DB, c.req.param('key'))))

// Create, or update given fields
api.post('/projects', async (c) => c.json({ key: await core.saveProject(c.env.DB, await c.req.json()) }))

api.patch('/projects/:key', async (c) =>
  c.json({ key: await core.saveProject(c.env.DB, { ...(await c.req.json()), key: c.req.param('key') }) }),
)

// ?project=ABC&status=todo,doing&assignee=sean|me&parent=ABC-1&label=bug&q=text&all=1&limit=50
api.get('/tickets', async (c) => {
  const q = c.req.query()
  const tickets = await core.listTickets(c.env.DB, {
    project: q.project,
    status: q.status?.split(',') as core.ListOpts['status'],
    assignee: q.assignee,
    parent: q.parent,
    label: q.label,
    q: q.q,
    all: q.all === '1',
    limit: q.limit ? Number(q.limit) : undefined,
  }, c.var.user)
  return c.json(tickets)
})

api.get('/tickets/:id', async (c) =>
  c.json(await core.getTicket(c.env.DB, c.req.param('id'), { notes: c.req.query('notes') === '1' })),
)

// One ticket or an array. Items with `id` update, items without create.
api.post('/tickets', async (c) => {
  const body = await c.req.json()
  return c.json({ ids: await core.saveTickets(c.env.DB, Array.isArray(body) ? body : [body], c.var.user) })
})

api.patch('/tickets/:id', async (c) => {
  const body = await c.req.json()
  return c.json({ ids: await core.saveTickets(c.env.DB, [{ ...body, id: c.req.param('id') }], c.var.user) })
})

api.get('/insights', async (c) => c.json(await core.insights(c.env.DB, Number(c.req.query('days')) || undefined)))

api.post('/feedback', async (c) => {
  const { text, id } = await c.req.json<{ text?: string; id?: string }>()
  if (!text?.trim()) return c.json({ error: 'text is required' }, 400)
  await core.logEvent(c.env.DB, { source: 'api', tool: 'feedback', ticket: id, detail: text.trim(), author: c.var.user })
  return c.json({ ok: true })
})

app.route('/api', api)

// MCP auth: key in URL (/mcp/<key>) or bearer header (/mcp). Each user has their own key.
// Fail with 403, not 401: a 401 makes MCP clients start an OAuth flow, which cradle does not have.
const mcpAuth: MiddlewareHandler<App> = async (c, next) => {
  const key = c.req.param('key')
  const u = key
    ? await findUser(c.env, key, mcpKey)
    : await findUser(c.env, c.req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1])
  if (u) {
    c.set('user', u.name)
    return next()
  }
  const message = `cradle: bad or missing key. Get the MCP URL at ${new URL(c.req.url).origin}/t/connect`
  return c.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message } }, 403)
}

const mcp = (c: Context<App>) => handleMcp(c.req.raw, c.env.DB, (p) => c.executionCtx.waitUntil(p), c.var.user)
app.all('/mcp', mcpAuth, mcp)
app.all('/mcp/:key', mcpAuth, mcp)

app.route('/t', web)

// Signed by GitHub, not the bearer token
app.post('/gh', async (c) => {
  const [status, text] = await handleGithub(c.req.raw, c.env)
  return c.text(text, status)
})

export default {
  fetch: app.fetch,
  // Daily cron (wrangler.jsonc)
  async scheduled(_ctrl, env) {
    const ids = await core.purgeCancelled(env.DB)
    if (ids.length) console.log(`purged cancelled: ${ids.join(', ')}`)
    await core.purgeEvents(env.DB)
  },
} satisfies ExportedHandler<Env>
