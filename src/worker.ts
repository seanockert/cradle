// Worker entry (wrangler.jsonc main): the Hono app plus the daily cron
import * as core from './core'
import app from './index'

export default {
  fetch: app.fetch,
  // Daily cron (wrangler.jsonc)
  async scheduled(_ctrl, env) {
    const ids = await core.purgeCancelled(env.DB)
    if (ids.length) console.log(`purged cancelled: ${ids.join(', ')}`)
    await core.purgeEvents(env.DB)
  },
} satisfies ExportedHandler<Env>
