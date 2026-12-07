// Read-only HTML view: /t (open tickets), /t/p/:key (project), /t/insights, /t/:id, /t/:id.md (export), /t/connect (setup for agents and CLI). Token login, cookie session.
import { Hono, type MiddlewareHandler } from 'hono'
import { html, raw } from 'hono/html'
import { getCookie, setCookie } from 'hono/cookie'
import { Marked } from 'marked'
import * as core from './core'
import { exportMd, exportName, idleDays, insightsMd, promptMd, summary } from './format'
import { derive, findUser, mcpKey, type User } from './secret'
import LOGO from './logo.svg'

type App = { Bindings: Env; Variables: { user: User } }

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

// Raw HTML in markdown is shown as text. Only http(s), mailto and relative links.
const md = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => esc(text),
    link({ href, tokens }) {
      const text = this.parser.parseInline(tokens)
      return /^(https?:|mailto:|\/|#)/i.test(href) ? `<a href="${esc(href)}">${text}</a>` : text
    },
  },
})

// Login: paste your token once, get a 30-day cookie. Cookie value is derived from the token, so changing it logs out.
const COOKIE = 'cradle'
const session = (token: string) => derive(token, 'web')

const auth: MiddlewareHandler<App> = async (c, next) => {
  if (c.req.path === '/t/login') return next()
  const u = await findUser(c.env, getCookie(c, COOKIE), session)
  if (u) {
    c.set('user', u)
    return next()
  }
  return c.redirect(`/t/login?next=${encodeURIComponent(c.req.path)}`)
}

// Layout classes (stack, inline) from https://seanockert.com/css-layouts
const CSS = `:root{--fg:#1c1c1c;--muted:#6e6e6e;--line:#e8e8e8;--soft:#f4f4f3;--bg:#fff;--link:#0b62d6;--backlog:#7c3aed;--todo:#d97706;--doing:#2563eb;--done:#16a34a;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--fg:#e4e4e4;--muted:#949494;--line:#2c2c2c;--soft:#222;--bg:#141414;--link:#6aa8ff;--backlog:#a78bfa;--todo:#fbbf24;--doing:#60a5fa;--done:#4ade80}}
*{box-sizing:border-box}
html{font-size:clamp(100%,95% + .25vw,112.5%);-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{font:1rem/1.6 system-ui,sans-serif;max-width:calc(80ch + 2.5rem);margin:0 auto;padding:1.5rem 1.25rem 4rem;color:var(--fg);background:var(--bg)}
[class^=inline],[class*=' inline'],[class^=stack],[class*=' stack']{--gap:.75rem;display:flex;gap:var(--gap)}
[class^=inline],[class*=' inline']{align-items:center;flex-wrap:wrap}
[class^=stack],[class*=' stack']{flex-direction:column}
.inline-half,.stack-half{--gap:.375rem}.stack-2x{--gap:1.5rem}.inline-between{justify-content:space-between}
ul[class]{list-style:none;margin:0;padding:0}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:.15em}
nav{padding-bottom:1rem;border-bottom:1px solid var(--line)}nav .brand{--gap:.4rem;color:var(--fg);font-weight:600}nav .brand svg{width:1.5rem;height:1.5rem}
h1{font-size:1.6rem;line-height:1.25;margin:0;text-wrap:balance}
h2{font-size:1.05rem;margin:2rem 0 .5rem}h2 a{color:inherit}
h3{font-size:1rem;margin:1.5rem 0 .4rem}
.muted,.l{color:var(--muted)}.idle{color:var(--todo)}.l{font-size:.875rem}.ctx{color:var(--muted);margin:0 0 .5rem}
.id{font-family:ui-monospace,monospace;font-size:.875rem;color:var(--muted)}
.pill{display:inline-block;min-width:4.5rem;text-align:center;font-size:.875rem;padding:.05rem .5rem;border-radius:99px;color:var(--muted);background:color-mix(in srgb,currentColor 12%,transparent)}
.st-todo{color:var(--todo)}.st-backlog{color:var(--backlog);background:none;box-shadow:inset 0 0 0 1px color-mix(in srgb,currentColor 35%,transparent)}.st-doing{color:var(--doing)}.st-done{color:var(--done)}.st-cancelled{color:var(--muted);text-decoration:line-through}
.rows{display:grid;grid-template-columns:5rem minmax(4rem,max-content) 1fr fit-content(40%);gap:.5rem .75rem}
.rows li{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:baseline}.rows .pill{width:100%}
.rows .t{color:var(--fg)}.rows .tags{text-align:right}.rows .closed .t{color:var(--muted)}
@media(max-width:560px){.rows{display:flex;flex-direction:column;gap:1rem}
.rows li{grid-template-columns:auto auto 1fr;grid-template-areas:'pill id tags' 'title title title';gap:.2rem .5rem;align-items:center}
.rows .pill{grid-area:pill;width:auto;min-width:0}.rows .id{grid-area:id}.rows .tags{grid-area:tags}.rows .title{grid-area:title;line-height:1.4}
.group .rows li{grid-template-columns:auto 1fr;grid-template-areas:'id tags' 'title title'}.group .rows .pill{display:none}}
.meta{display:grid;grid-template-columns:max-content 1fr;gap:.3rem 1.5rem;margin:0}.meta dt{color:var(--muted)}.meta dd{margin:0}
.body{border-top:1px solid var(--line)}.body>:first-child{margin-top:1.5rem}
.body p,.body li,.ctx,.rows .title{text-wrap:pretty}.body p,.body li{max-width:65ch}
li:has(>input[type=checkbox]){list-style:none;position:relative}
li>input[type=checkbox]{appearance:none;position:absolute;left:-1.5rem;top:calc((1.6em - .875rem)/2);width:.875rem;height:.875rem;margin:0;border:1.5px solid var(--muted);border-radius:3px}
li>input[type=checkbox]:checked{border-color:var(--done);background:var(--done) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='white' stroke-width='2.5'/%3E%3C/svg%3E") center/100% no-repeat}
pre,code{font-family:ui-monospace,monospace;font-size:.875em}pre code{font-size:1em}small{font-size:.875rem}
:not(pre)>code{background:var(--soft);padding:.1rem .3rem;border-radius:4px;display:inline-block;max-width:100%;overflow-wrap:anywhere}
pre{background:var(--soft);padding:.75rem 1rem;border-radius:6px;overflow-x:auto}
section>h2{margin:0}
.notes{display:grid;gap:.5rem}.notes li{display:grid;grid-template-columns:max-content 1fr;gap:.75rem;align-items:baseline}.notes time{color:var(--muted);font-family:ui-monospace,monospace;font-size:.875rem}
input[type=password]{width:100%;padding:.5rem .6rem;font:inherit;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:inherit}
button{font:inherit;padding:.4rem 1rem;border:0;border-radius:6px;background:var(--fg);color:var(--bg);cursor:pointer}
.link{padding:0;background:none;color:var(--link)}.link:hover{text-decoration:underline;text-underline-offset:.15em}
.branch{font-family:ui-monospace,monospace;font-size:.875em;padding:.3rem;line-height:1;border-radius:4px;background:var(--soft);color:inherit;text-align:left;overflow-wrap:anywhere}.branch:hover{background:var(--line)}
.copy{display:flex;align-items:flex-start;gap:.5rem;padding-right:.5rem;background:var(--soft);border-radius:6px}.copy.one{align-items:center}
.group summary{display:flex;justify-content:space-between;align-items:center;list-style:none;cursor:pointer;font-weight:600}
.dot{display:inline-block;width:.6rem;height:.6rem;margin-right:.5rem;border-radius:50%;background:currentColor}.dot.st-backlog{background:none}
.group summary::-webkit-details-marker{display:none}.group summary::after{content:'+';color:var(--muted);font-weight:400;font-size:1.1rem;line-height:1}
.group[open]{padding-bottom:1.25rem}.group[open] summary{margin-bottom:.5rem}.group[open] summary::after{content:'−'}.group[open] .one{display:none}
.copy pre{flex:1;min-width:0;margin:0}.copy button{flex:none;margin-top:.5rem;font-size:.875rem;padding:.2rem .6rem}.copy.one button{margin:0}`

const nav = (links: unknown = '') =>
  html`<nav class="inline-between"><a class="brand inline" href="/t">${raw(LOGO)}cradle</a><span class="inline">${links}</span></nav>`

// [data-copy] buttons copy their value
const COPY_JS = `document.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => {
  await navigator.clipboard.writeText(b.dataset.copy); const t = (b.dataset.label ??= b.textContent)
  b.style.minWidth = b.offsetWidth + 'px'; b.textContent = 'copied'; setTimeout(() => b.textContent = t, 1500)
})`

const HEAD = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#fff" media="(prefers-color-scheme:light)">
<meta name="theme-color" content="#141414" media="(prefers-color-scheme:dark)">`

const page = (title: string, body: unknown) =>
  html`${raw(HEAD)}
<title>${title}</title><style>${raw(CSS)}</style></head><body class="stack-2x">${body}<script>${raw(COPY_JS)}</script></body></html>`

export const home = () =>
  html`${raw(HEAD)}
<title>cradle</title><style>${raw(CSS)}
body{min-height:100vh;margin:0;padding:1.25rem;justify-content:center;align-items:center;max-width:none}body svg{width:min(160px,35vw);height:auto}</style></head><body class="stack">${raw(LOGO)}</body></html>`

type Row = Record<string, any>

const idLink = (id: string) => html`<a class="id" href="/t/${id}">${id}</a>`

const labelLinks = (labels?: string[]) => labels?.map((l) => html` <a class="l" href="/t?label=${encodeURIComponent(l)}">#${l}</a>`) ?? ''

const closed = (status: string) => status === 'done' || status === 'cancelled'

// Row: pill, id, title, labels. Narrow screens put the title below. Groups hide the pill.
const item = (t: Row, idle = idleDays(t)) =>
  html`<li${closed(t.status) ? html` class="closed"` : ''}><div class="pill st-${t.status}">${t.status}</div><div class="id">${t.id}</div><div class="title"><a class="t" href="/t/${t.id}">${t.title}</a></div><div class="tags">${idle ? html`<small class="idle">idle ${idle}d</small> ` : ''}${labelLinks(t.labels)}${
    t.assignee ? html` <small class="muted">@${t.assignee}</small>` : ''
  }</div></li>`

const list = (rows: Row[]) => html`<ul class="rows">${rows.map((t) => item(t))}</ul>`

// One group per status, in work order. Closed groups start collapsed.
const GROUP_ORDER = ['doing', 'todo', 'backlog', 'done', 'cancelled']
const byStatus = (rows: Row[]) =>
  GROUP_ORDER.map((s) => {
    const g = rows.filter((t) => t.status === s)
    return g.length
      ? html`<details class="group"${closed(s) ? '' : html` open`}><summary><span><span class="dot st-${s}"></span>${s[0].toUpperCase() + s.slice(1)} <span class="${g.length === 1 ? 'muted one' : 'muted'}">(${g.length})</span></span></summary>${list(g)}</details>`
      : ''
  })

export const web = new Hono<App>()

web.use(auth)

web.onError((err, c) => {
  const { status, error } = core.errorInfo(err)
  return c.html(page('cradle', html`${nav()}<p>${error}</p>`), status)
})

// Redirect to /t paths only
const safeNext = (n?: string) => (n && /^\/t(\/[\w.-]+)*$/.test(n) ? n : '/t')

const loginPage = (next: string, error = '') =>
  page(
    'cradle login',
    html`${nav()}<form class="stack" method="post" action="/t/login"><input type="hidden" name="next" value="${next}">
${error ? html`<p class="muted" style="margin:0">${error}</p>` : ''}
<input type="password" name="token" placeholder="token" autofocus required>
<div><button>Log in</button></div></form>`,
  )

web.get('/login', (c) => c.html(loginPage(safeNext(c.req.query('next')))))

web.post('/login', async (c) => {
  const form = await c.req.parseBody()
  const next = safeNext(String(form.next ?? ''))
  const u = await findUser(c.env, String(form.token ?? ''))
  if (!u) return c.html(loginPage(next, 'Wrong token.'), 401)
  setCookie(c, COOKIE, await session(u.token), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/t',
    maxAge: 60 * 60 * 24 * 30,
  })
  return c.redirect(next)
})

web.get('/', async (c) => {
  const label = c.req.query('label') || undefined
  const [projects, tickets] = await Promise.all([
    core.listProjects(c.env.DB),
    core.listTickets(c.env.DB, { all: true, label, limit: 500 }),
  ])
  const groups = projects.map((p: Row) => {
    const rows = tickets.filter((t: Row) => t.id.startsWith(`${p.key}-`))
    return rows.length
      ? html`<section class="stack-half"><h2><a href="/t/p/${p.key}">${p.key} · ${p.name}</a></h2>${p.description ? html`<p class="ctx">${summary(p.description)}</p>` : ''}${byStatus(rows)}</section>`
      : ''
  })
  return c.html(
    page(
      'cradle',
      html`${nav(html`${label ? html`<span class="muted">#${label}</span><a href="/t">all labels</a>` : ''}<a href="/t/insights">insights</a>`)}${
        tickets.length ? groups : html`<p>No tickets.</p>`
      }`,
    ),
  )
})

const copyBlock = (text: string) => html`<div class="copy${text.includes('\n') ? '' : ' one'}"><pre><code>${text}</code></pre><button type="button" data-copy="${text}">copy</button></div>`

web.get('/connect', async (c) => {
  const origin = new URL(c.req.url).origin
  const mcpUrl = `${origin}/mcp/${await mcpKey(c.var.user.token)}`
  const config = JSON.stringify({ mcpServers: { cradle: { type: 'http', url: mcpUrl } } }, null, 2)
  return c.html(
    page(
      'cradle connect',
      html`${nav()}
<header class="stack-half"><h1>Connect</h1><p class="ctx">${c.var.user.name ? html`These are your own URL and token, ${c.var.user.name}. Do not share them.` : 'This URL gives full access to your tickets over MCP. Share it only with people you trust.'}</p></header>
<section class="stack-half"><h2>Claude Code</h2><p class="ctx">Run in a terminal. Then restart Claude Code sessions.</p>
${copyBlock(`claude mcp add --scope user --transport http cradle ${mcpUrl}`)}</section>
<section class="stack-half"><h2>Claude Desktop and claude.ai</h2><p class="ctx">Settings, Connectors, Add custom connector. Use this URL.</p>
${copyBlock(mcpUrl)}</section>
<section class="stack-half"><h2>Other agents</h2><p class="ctx">MCP config, HTTP transport.</p>
${copyBlock(config)}</section>
<section class="stack-half"><h2>CLI</h2><p class="ctx">Needs <a href="https://bun.sh">Bun</a>. The login command asks for your token.</p>
${copyBlock(`bun install -g github:seanockert/cradle\ncradle login ${origin}`)}</section>`,
    ),
  )
})

web.get('/insights', async (c) => {
  const r = await core.insights(c.env.DB, Number(c.req.query('days')) || undefined)
  return c.html(page('cradle insights', html`${nav()}<div class="body">${raw(await md.parse(insightsMd(r)))}</div>`))
})

web.get('/p/:key', async (c) => {
  const [p, tickets] = await Promise.all([
    core.getProject(c.env.DB, c.req.param('key')),
    core.listTickets(c.env.DB, { project: c.req.param('key'), all: true, limit: 500 }),
  ])
  return c.html(
    page(
      `${p.key} ${p.name}`,
      html`${nav()}
<header class="stack-half"><span class="id">${p.key}</span><h1>${p.name}</h1>${p.repos?.length ? html`<p class="ctx">repos: ${p.repos.join(', ')}</p>` : ''}</header>
${p.description ? html`<div class="body">${raw(await md.parse(p.description))}</div>` : html`<p class="muted">No context yet.</p>`}
<section class="stack-half"><h2>Tickets</h2>${tickets.length ? byStatus(tickets) : html`<p class="muted">None.</p>`}</section>`,
    ),
  )
})

web.get('/:file{[A-Za-z]{2,5}-\\d+\\.md}', async (c) => {
  const t = await core.getTicket(c.env.DB, c.req.param('file').slice(0, -3), { notes: true })
  c.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(exportName(t))}`)
  return c.body(exportMd(t), 200, { 'content-type': 'text/markdown; charset=utf-8' })
})

web.get('/:id', async (c) => {
  const id = c.req.param('id')
  const [t, p]: Row[] = await Promise.all([core.getTicket(c.env.DB, id, { notes: true }), core.getProject(c.env.DB, id.split('-')[0])])
  const rows: [string, unknown][] = [
    ['status', html`<span class="pill st-${t.status}">${t.status}</span>`],
    ['labels', t.labels?.length && labelLinks(t.labels)],
    ['assignee', t.assignee],
    ['branch', t.branch && html`<button type="button" class="branch" data-copy="${t.branch}" title="Copy branch name">${t.branch}</button>`],
    ['pr', t.pr && html`<a href="${/^https?:/.test(t.pr) ? t.pr : '#'}">${t.pr}</a>`],
    ['parent', t.parent && idLink(t.parent)],
    ['blocked by', t.blocked_by?.length && t.blocked_by.map((b: string) => html`${idLink(b)} `)],
    ['updated', t.updated],
  ]
  return c.html(
    page(
      `${t.id} ${t.title}`,
      html`${nav(html`<button type="button" class="link" data-copy="${promptMd(t, p)}">copy prompt</button><a href="/t/${t.id}.md">export .md</a>`)}
<header class="stack-half"><span class="id">${t.id}</span><h1>${t.title}</h1></header>
<dl class="meta">${rows.filter(([, v]) => v).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
${t.body ? html`<div class="body">${raw(await md.parse(t.body))}</div>` : ''}
${t.children?.length ? html`<section class="stack-half"><h2>Sub-tickets</h2>${list(t.children)}</section>` : ''}
${
  t.notes?.length
    ? html`<section class="stack-half"><h2>Notes</h2><ul class="notes">${t.notes.map((n: Row) => html`<li><time>${n.ts.slice(0, 16)}</time><div>${n.author ? html`<span class="muted">@${n.author}</span> ` : ''}${n.text}</div></li>`)}</ul></section>`
    : ''
}`,
    ),
  )
})
