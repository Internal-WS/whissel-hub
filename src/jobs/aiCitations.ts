// AI citations: how often ChatGPT and Google's AI Overviews cite each SEO client's website as a source (DataForSEO LLM
// Mentions, target_metrics). Paid: about US$0.10 per client per run, so it runs on its own, not in the nightly pull.
// DataForSEO refreshes this data on a roughly 60-day cycle; once a month is plenty.
//
// Run: pnpm jobs:ai [--client=<slug>] [--sandbox] [--write]
//   --sandbox  DataForSEO's free sandbox (sample answers, never saved)
//   --write    save this month's numbers (seo_monthly, source 'ai'); without it, only prints them
// Refuses to start when the run could cost more than DATAFORSEO_DAILY_LIMIT_USD.
import { and, eq, isNotNull } from 'drizzle-orm'
import { clients, seoMonthly, type AiMonth } from '../db/schema'
import { SEO_KINDS } from '../lib/format'
import { db, getJson, num, pg, recentMonths, round } from './common'

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1]
const flag = (k: string) => process.argv.includes(`--${k}`)
const sandbox = flag('sandbox'), write = flag('write') && !sandbox, only = arg('client')
const PER_CLIENT_USD = 0.11 // US$0.10 a task + US$0.001 a row, with room to spare

type Metric = { key?: string; mentions?: number; ai_search_volume?: number }
type Reply = { cost?: number; tasks?: { status_code: number; status_message: string; cost?: number; result?: { aggregated_metrics?: { total?: Metric; platform?: Metric[] } }[] | null }[] }

// the bare domain DataForSEO wants: no scheme, no www., no path
export const domainOf = (website: string) => website.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#]/)[0].toLowerCase()

async function main() {
  const login = process.env.DATAFORSEO_LOGIN, password = process.env.DATAFORSEO_PASSWORD
  if (!login || !password) throw new Error('DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are not set in .env.')
  const list = (await db.select().from(clients).where(and(eq(clients.active, true), isNotNull(clients.website))))
    .filter((c) => c.contentTypes.some((t) => SEO_KINDS.includes(t.kind)) && (!only || c.slug === only) && domainOf(c.website!))
  if (!list.length) throw new Error(only ? `No active SEO client "${only}" with a website.` : 'No active SEO clients with a website.')

  const limit = Number(process.env.DATAFORSEO_DAILY_LIMIT_USD) || 0, most = round(list.length * PER_CLIENT_USD)
  if (!sandbox && (!limit || most > limit)) throw new Error(`This run could cost up to US$${most} for ${list.length} client(s); DATAFORSEO_DAILY_LIMIT_USD is ${limit ? `US$${limit}` : 'not set'}. Nothing was sent.`)

  const host = sandbox ? 'https://sandbox.dataforseo.com' : 'https://api.dataforseo.com'
  const auth = `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`
  const month = recentMonths(1)[0]
  let spent = 0
  console.log(`${sandbox ? 'Sandbox (sample data, free)' : 'Live'}: ${list.length} client(s)${sandbox ? '' : `, at most US$${most}`}${write ? ', saving' : ', not saving (add --write)'}.`)

  for (const c of list) {
    const domain = domainOf(c.website!)
    try {
      // cited as a source in the answer ("sources"), on both platforms; ChatGPT only has US English, so both use it
      const body = [{ target: [{ domain, search_filter: 'include', search_scope: ['sources'], include_subdomains: true }], location_code: 2840, language_code: 'en', tag: c.slug }]
      const r = await getJson<Reply>(`${host}/v3/ai_optimization/llm_mentions/target_metrics/live`, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(150_000) })
      const t = r.tasks?.[0]
      spent += num(t?.cost ?? r.cost)
      if (!t || t.status_code !== 20000) throw new Error(t ? `${t.status_code} ${t.status_message}` : 'no task in the reply')
      const m = t.result?.[0]?.aggregated_metrics
      const by = (k: string) => m?.platform?.find((p) => p.key === k)
      const data: AiMonth = {
        domain, citations: num(m?.total?.mentions), aiSearchVolume: num(m?.total?.ai_search_volume),
        platforms: { chatGpt: num(by('chat_gpt')?.mentions), google: num(by('google')?.mentions) },
        checkedAt: new Date().toISOString(),
      }
      console.log(`${c.slug} (${domain}): ${data.citations} citations (ChatGPT ${data.platforms.chatGpt}, Google AI ${data.platforms.google}), AI search volume ${data.aiSearchVolume}`)
      if (write) await db.insert(seoMonthly).values({ clientId: c.id, month, source: 'ai', data })
        .onConflictDoUpdate({ target: [seoMonthly.clientId, seoMonthly.month, seoMonthly.source], set: { data, syncedAt: new Date() } })
    } catch (e) {
      console.log(`${c.slug} (${domain}): failed: ${(e as Error).message}`)
    }
  }
  console.log(`Done. DataForSEO charged US$${round(spent, 4)}.`)
}

main().catch((e) => { console.error((e as Error).message); process.exitCode = 1 }).finally(() => pg.end())
