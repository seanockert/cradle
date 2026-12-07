// Values derived from a token (TOKEN or a USERS token), so there are no extra secrets. Changing a token changes all of them.
import { timingSafeEqual } from 'hono/utils/buffer'

export const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

export const derive = async (token: string, purpose: 'gh' | 'web' | 'mcp') =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`cradle-${purpose}:${token}`)))

export const webhookSecret = (token: string) => derive(token, 'gh')

// MCP URL key: /mcp/<key>. Opens MCP only, not REST.
export const mcpKey = (token: string) => derive(token, 'mcp')

// Constant-time compare. Empty never matches, so a missing TOKEN denies all.
export const same = async (a?: string | null, b?: string | null) => !!a && !!b && (await timingSafeEqual(a, b))

// A token holder. TOKEN has no name. USERS (JSON {"name":"token"}) gives each user a token.
// A USERS entry with the same value as TOKEN gives that token a name.
export type User = { name?: string; token: string }
type Secrets = { TOKEN?: string; USERS?: string }

const NAME = /^[a-z0-9][a-z0-9_-]{0,30}$/

export function users(env: Secrets): User[] {
  const list: User[] = []
  if (env.USERS) {
    try {
      for (const [name, token] of Object.entries(JSON.parse(env.USERS))) {
        if (NAME.test(name) && typeof token === 'string' && token) list.push({ name, token })
        else console.error(`USERS: skipped "${name}". Name: a-z 0-9 _ -, max 31 chars. Token: a non-empty string`)
      }
    } catch {
      console.error('USERS is not valid JSON')
    }
  }
  if (env.TOKEN) list.push({ token: env.TOKEN })
  return list
}

// The user whose token, or the value `from` derives from it, matches `given`
export async function findUser(env: Secrets, given?: string | null, from: (token: string) => string | Promise<string> = (t) => t) {
  for (const u of users(env)) if (await same(given, await from(u.token))) return u
}
