// Google Business Profile → gbp_daily (views, calls, directions, website clicks, bookings per location per day) and
// gbp_locations_current (name, address, rating, review count). Straight from Google with the hub's own Google sign-in
// (the same refresh token as Search Console and GA4), never through a third-party tool.
// Needs: the business.manage permission on the sign-in (`pnpm google:token --save`), Business Profile API access approved
// by Google for the Cloud project, and these APIs turned on in that project: My Business Account Management API,
// My Business Business Information API, Business Profile Performance API and Google My Business API (reviews).
import { and, eq, sql } from 'drizzle-orm'
import { gbpDaily, gbpLocationsCurrent, type GbpKeyword } from '../db/schema'
import { db, getJson, dayIn, chunks, type Client } from './common'
import { oauthToken } from './google'

export const GBP_SCOPE = 'https://www.googleapis.com/auth/business.manage'
export const isGbpLocation = (s: string) => /^accounts\/\d+\/locations\/\d+$/.test(s)

// Google's errors in plain words: the three things that block a new setup
export function gbpProblem(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e)
  if (/insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(msg)) return 'the Google sign-in has no Business Profile permission yet: run `pnpm google:token --save` again and tick every box'
  if (/quota|rate ?limit|RESOURCE_EXHAUSTED/i.test(msg) && /^(403|429)/.test(msg)) return 'Google hasn\'t approved Business Profile API access for this Cloud project yet (its quota is 0)'
  if (/has not been used in project|is disabled|SERVICE_DISABLED/i.test(msg)) return `a Business Profile API is turned off in the Cloud project: ${msg.match(/([A-Za-z ]+API)/)?.[1]?.trim() || 'turn on the four Business Profile APIs'}`
  if (/^(403|404)/.test(msg)) return `no access to this profile: add the hub's Google account as a Manager on it (${msg})`
  return msg
}

async function get<T>(url: string) {
  const token = await oauthToken() // always the sign-in: a service account can't be a Manager on a profile
  try { return await getJson<T>(url, { headers: { authorization: `Bearer ${token}` } }) } catch (e) { throw new Error(gbpProblem(e)) }
}

// every Business Profile location the hub's Google account can see (for `pnpm gbp:locations`)
export type GbpListing = { name: string; title: string; address: string; website: string }
export async function listGbpLocations(): Promise<GbpListing[]> {
  const accounts: string[] = []
  for (let page = ''; ;) {
    const r = await get<{ accounts?: { name: string }[]; nextPageToken?: string }>(`https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20${page ? `&pageToken=${page}` : ''}`)
    accounts.push(...(r.accounts ?? []).map((a) => a.name))
    if (!r.nextPageToken) break
    page = encodeURIComponent(r.nextPageToken)
  }
  const out = new Map<string, GbpListing>()
  for (const acct of accounts) {
    for (let page = ''; ;) {
      const r = await get<{ locations?: Loc[]; nextPageToken?: string }>(`https://mybusinessbusinessinformation.googleapis.com/v1/${acct}/locations?readMask=name,title,storefrontAddress,websiteUri&pageSize=100${page ? `&pageToken=${page}` : ''}`)
      for (const l of r.locations ?? []) {
        const id = l.name.replace(/^locations\//, '')
        // a location shared through several accounts appears once
        if (![...out.keys()].some((k) => k.endsWith(`/locations/${id}`))) out.set(`${acct}/locations/${id}`, { name: `${acct}/locations/${id}`, title: l.title ?? '', address: addressOf(l), website: l.websiteUri ?? '' })
      }
      if (!r.nextPageToken) break
      page = encodeURIComponent(r.nextPageToken)
    }
  }
  return [...out.values()]
}

type Loc = { name: string; title?: string; websiteUri?: string; storefrontAddress?: { addressLines?: string[]; locality?: string; administrativeArea?: string } }
const addressOf = (l: Loc) => [l.storefrontAddress?.addressLines?.join(', '), l.storefrontAddress?.locality, l.storefrontAddress?.administrativeArea].filter(Boolean).join(', ')

// each Google metric and the columns it adds to (Search and Maps views keep their phone part apart too)
const METRICS = {
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: ['searchViews'], BUSINESS_IMPRESSIONS_MOBILE_SEARCH: ['searchViews', 'searchMobile'],
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: ['mapsViews'], BUSINESS_IMPRESSIONS_MOBILE_MAPS: ['mapsViews', 'mapsMobile'],
  CALL_CLICKS: ['calls'], BUSINESS_DIRECTION_REQUESTS: ['directions'], WEBSITE_CLICKS: ['websiteClicks'], BUSINESS_BOOKINGS: ['bookings'],
} as const
type Field = (typeof METRICS)[keyof typeof METRICS][number]
type Series = { multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: { dailyMetric: keyof typeof METRICS; timeSeries?: { datedValues?: { date: { year: number; month: number; day: number }; value?: string }[] } }[] }[] }

const ymd = (d: string, key: string) => { const [y, m, dd] = d.split('-').map(Number); return `${key}.year=${y}&${key}.month=${m}&${key}.day=${dd}` }

// one client: every linked location. A first pull (no numbers stored yet) goes back 18 months, as far as Google keeps.
export async function syncGbp(c: Client, daysArg: number | null) {
  const errors = new Map<string, string[]>() // message → locations, so one Google problem shows once, not per location
  let days = 0, done = 0
  for (const loc of c.gbpLocations) {
    const id = loc.split('/').pop()!, short = `locations/${id}`
    try {
      const [had] = await db.select({ n: sql<number>`count(*)::int` }).from(gbpDaily).where(and(eq(gbpDaily.clientId, c.id), eq(gbpDaily.location, short)))
      const back = daysArg ?? (had.n ? 35 : 540)
      const q = `${Object.keys(METRICS).map((m) => `dailyMetrics=${m}`).join('&')}&${ymd(dayIn(back), 'dailyRange.startDate')}&${ymd(dayIn(1), 'dailyRange.endDate')}`
      const r = await get<Series>(`https://businessprofileperformance.googleapis.com/v1/${short}:fetchMultiDailyMetricsTimeSeries?${q}`)
      const byDay = new Map<string, Record<Field, number>>()
      for (const s of r.multiDailyMetricTimeSeries?.flatMap((x) => x.dailyMetricTimeSeries ?? []) ?? []) {
        const fields = METRICS[s.dailyMetric]
        if (!fields) continue
        for (const v of s.timeSeries?.datedValues ?? []) {
          const day = `${v.date.year}-${String(v.date.month).padStart(2, '0')}-${String(v.date.day).padStart(2, '0')}`
          const row = byDay.get(day) ?? { searchViews: 0, mapsViews: 0, searchMobile: 0, mapsMobile: 0, calls: 0, directions: 0, websiteClicks: 0, bookings: 0 }
          for (const f of fields) row[f] += Number(v.value ?? 0) || 0 // Google leaves the value out on days with none
          byDay.set(day, row)
        }
      }
      for (const part of chunks([...byDay])) {
        await db.insert(gbpDaily).values(part.map(([day, v]) => ({ clientId: c.id, location: short, day, ...v })))
          .onConflictDoUpdate({ target: [gbpDaily.clientId, gbpDaily.location, gbpDaily.day], set: { searchViews: sql`excluded.search_views`, mapsViews: sql`excluded.maps_views`, searchMobile: sql`excluded.search_mobile`, mapsMobile: sql`excluded.maps_mobile`, calls: sql`excluded.calls`, directions: sql`excluded.directions`, websiteClicks: sql`excluded.website_clicks`, bookings: sql`excluded.bookings` } })
      }
      days = Math.max(days, byDay.size)

      // name, address, rating and review count (the reviews endpoint needs the account part of the name)
      const info = await get<Loc>(`https://mybusinessbusinessinformation.googleapis.com/v1/${short}?readMask=name,title,storefrontAddress`)
      const rev = isGbpLocation(loc) ? await get<{ averageRating?: number; totalReviewCount?: number }>(`https://mybusiness.googleapis.com/v4/${loc}/reviews?pageSize=1`).catch(() => null) : null
      const row = { title: info.title ?? null, address: addressOf(info) || null, rating: rev?.averageRating ?? null, reviewCount: rev?.totalReviewCount ?? null, syncedAt: new Date() }
      await db.insert(gbpLocationsCurrent).values({ clientId: c.id, location: short, ...row })
        .onConflictDoUpdate({ target: [gbpLocationsCurrent.clientId, gbpLocationsCurrent.location], set: row })
      done++
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.set(msg, [...(errors.get(msg) ?? []), short])
    }
  }
  // locations unlinked since the last pull drop off the list (their daily numbers stay)
  const keep = c.gbpLocations.map((l) => `locations/${l.split('/').pop()}`)
  const current = await db.select({ location: gbpLocationsCurrent.location }).from(gbpLocationsCurrent).where(eq(gbpLocationsCurrent.clientId, c.id))
  for (const { location } of current) if (!keep.includes(location)) await db.delete(gbpLocationsCurrent).where(and(eq(gbpLocationsCurrent.clientId, c.id), eq(gbpLocationsCurrent.location, location)))
  // any failed location is reported (saved on the client's Connections page); the ones that worked are already stored
  if (errors.size) throw new Error(`${done ? `${done} of ${c.gbpLocations.length} locations pulled; ` : ''}${[...errors].map(([msg, locs]) => (c.gbpLocations.length > 1 ? `${locs.length === c.gbpLocations.length ? 'all locations' : locs.join(', ')}: ${msg}` : msg)).join(' ')}`)
  return `${done} locations, ${days} days`
}

// the search terms people used to find the client's profiles in one month (for the SEO report): every linked location
// added up, most first. Google gives a count only above a threshold (15); under it, it only says "fewer than" that.
type KeywordCount = { searchKeyword: string; insightsValue?: { value?: string; threshold?: string } }
type KeywordPage = { searchKeywordsCounts?: KeywordCount[]; nextPageToken?: string }
// the month's keywords for every linked location: all of them together, and each location's own (keyed like gbp_daily.location)
export async function gbpKeywords(c: Client, month: string): Promise<{ all: GbpKeyword[]; byLocation: Record<string, GbpKeyword[]> }> {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7))
  const range = `monthlyRange.startMonth.year=${y}&monthlyRange.startMonth.month=${m}&monthlyRange.endMonth.year=${y}&monthlyRange.endMonth.month=${m}`
  const by = new Map<string, GbpKeyword>(), byLocation: Record<string, GbpKeyword[]> = {}
  const add = (into: Map<string, GbpKeyword>, k: KeywordCount) => {
    const key = k.searchKeyword.trim().toLowerCase(), cur = into.get(key) ?? { keyword: k.searchKeyword.trim(), impressions: 0 }
    if (k.insightsValue?.value != null) { cur.impressions += Number(k.insightsValue.value) || 0; delete cur.under }
    else if (!cur.impressions && k.insightsValue?.threshold) cur.under = Number(k.insightsValue.threshold) || undefined
    into.set(key, cur)
  }
  const sorted = (from: Map<string, GbpKeyword>) => [...from.values()].sort((a, b) => b.impressions - a.impressions || a.keyword.localeCompare(b.keyword))
  for (const loc of c.gbpLocations) {
    const short = `locations/${loc.split('/').pop()}`, own = new Map<string, GbpKeyword>()
    for (let page = '', n = 0; n < 10; n++) { // at most 1,000 terms a location
      const r = await get<KeywordPage>(`https://businessprofileperformance.googleapis.com/v1/${short}/searchkeywords/impressions/monthly?${range}&pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`)
      for (const k of r.searchKeywordsCounts ?? []) { add(by, k); add(own, k) }
      if (!r.nextPageToken) break
      page = r.nextPageToken
    }
    byLocation[short] = sorted(own)
  }
  return { all: sorted(by), byLocation }
}
