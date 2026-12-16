// Labels, kinds and number formats shared by every page.
export const KIND_LABEL: Record<string, string> = {
  blog: 'Blogs', location: 'Location pages', service: 'Service pages', experience: 'Experience pages', industry: 'Industry pages', benefit: 'Benefit pages',
  product: 'Product pages', collection: 'Collection pages', rental: 'Rental pages', owner: 'Owner pages', area: 'Area pages', gbp: 'GMB posts',
  ad: 'Ads', landing: 'Landing pages', video: 'Videos', graphic: 'Graphics',
}
export const MKT_KINDS = ['ad', 'landing', 'video', 'graphic']
export const SEO_KINDS = Object.keys(KIND_LABEL).filter((k) => !MKT_KINDS.includes(k))
export const isMkt = (k: string) => MKT_KINDS.includes(k)

export const PLAT: Record<string, string> = { google: 'Google', meta: 'Meta', tiktok: 'TikTok' }
export const TIERS = [['high', 'High'], ['mid', 'Mid'], ['low', 'Low']] as const
export const STAGES = [
  { key: 'prospect', label: 'Prospects', one: 'Prospect', help: 'Talking to them', date: 'createdAt', dot: 'bg-muted' },
  { key: 'pitched', label: 'Pitched', one: 'Pitched', help: 'Proposal sent', date: 'pitchedOn', dot: 'bg-blue' },
  { key: 'onboarding', label: 'Onboarding', one: 'Onboarding', help: 'Signed and being set up', date: 'signedOn', dot: 'bg-orange' },
  { key: 'active', label: 'Active', one: 'Active', help: 'Set up and running', date: 'onboardedOn', dot: 'bg-green' },
  { key: 'lost', label: 'Lost', one: 'Lost', help: 'Didn’t sign, or left', date: 'lostOn', dot: 'bg-red' },
] as const
export type StageKey = (typeof STAGES)[number]['key']
export const stageOf = (k: string) => STAGES.find((s) => s.key === k) ?? STAGES[0]
export const LOST_REASONS = ['Didn’t go ahead', 'Price', 'Went with another agency', 'Not happy with results', 'Budget cut or paused', 'Business closed or sold', 'Brought it in-house', 'Other']

const TZ = 'America/Toronto'
export const shortDay = (d: string | Date | null | undefined) =>
  d ? new Date(typeof d === 'string' && d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: TZ }) : '—'
export const longDay = (d: string | Date | null | undefined) =>
  d ? new Date(typeof d === 'string' && d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ }) : '—'
export const fmtBytes = (n: number | null | undefined) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
export const ago = (d: Date | string | null | undefined) => {
  if (!d) return 'never'
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000)
  return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
export const today = () => new Date().toISOString().slice(0, 10)
export const daysAgo = (d: string | null | undefined) => (d ? Math.floor((Date.now() - new Date(`${d}T12:00:00`).getTime()) / 864e5) : null)

export const compact = (n: number | null | undefined) =>
  n == null ? '—' : Intl.NumberFormat('en-CA', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: n >= 10000 ? 1 : 0 }).format(n)
export const money = (n: number | null | undefined, cur = 'CAD', digits = 0) =>
  n == null ? '—' : Intl.NumberFormat('en-CA', { style: 'currency', currency: cur, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n)
export const pct = (cur: number | null | undefined, prev: number | null | undefined) => (cur == null || !prev ? null : ((cur - prev) / Math.abs(prev)) * 100)
export const shortUrl = (u: string | null | undefined) => (u ? u.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') : '')
export const cleanUrl = (u: string) => { const t = u.trim(); return t ? (/^https?:\/\//i.test(t) ? t : `https://${t}`) : null }
