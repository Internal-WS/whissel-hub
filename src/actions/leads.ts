'use server'
// The lead tracker: add, change status, notes, spam, settings, import. Needs Marketing Hub access (Page access);
// lead settings also need All clients: Edit.
import { redirect } from 'next/navigation'
import { withFlash } from '@/lib/flash'
import { revalidatePath } from 'next/cache'
import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients, leads } from '@/db/schema'
import { requireAccess, can } from '@/lib/perm'
import { LEAD_SOURCE, LEAD_STATUS, importHash, leadLooksSpam, type ImportLead } from '@/lib/leads'

const go = (path: string, key: 'ok' | 'err', msg: string): never => { revalidatePath('/marketing', 'layout'); redirect(withFlash(path, key, msg)) }
const str = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? '').trim().slice(0, max)
const leadsPath = async (clientId: string) => `/marketing/clients/${(await db.query.clients.findFirst({ where: eq(clients.id, clientId), columns: { slug: true } }))?.slug}/leads`

// lead settings change how a client's leads arrive and who sees them: Marketing Hub and All clients: Edit
async function requireLeadSettings() {
  const me = await requireAccess('marketing')
  if (!can(me, 'clients', 'edit')) throw new Error('Lead settings need All clients: Edit.')
  return me
}

// a lead from a phone call, walk-in or email
export async function addLead(clientId: string, fd: FormData) {
  const me = await requireAccess('marketing')
  const back = await leadsPath(clientId)
  const lead = { name: str(fd, 'name', 200) || null, phone: str(fd, 'phone', 60) || null, email: str(fd, 'email', 200).toLowerCase() || null, message: str(fd, 'message', 5000) || null, campaign: str(fd, 'campaign', 200) || null }
  if (!lead.name && !lead.phone && !lead.email) return go(back, 'err', 'Add a name, phone or email.')
  const day = str(fd, 'day'), src = str(fd, 'source')
  await db.insert(leads).values({ ...lead, clientId, source: src in LEAD_SOURCE ? src : 'call', receivedAt: /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T17:00:00Z`) : new Date(), createdBy: me.id })
  return go(back, 'ok', 'Lead added')
}

export async function setLeadStatus(id: string, back: string, fd: FormData) {
  await requireAccess('marketing')
  const s = str(fd, 'status')
  if (!LEAD_STATUS.some(([k]) => k === s)) return go(back, 'err', 'Pick a status.')
  await db.update(leads).set({ status: s, ...(s !== 'new' ? { spamGuess: s === 'spam' } : {}), updatedAt: new Date() }).where(eq(leads.id, id))
  return go(back, 'ok', 'Status saved')
}

// confirm or dismiss the intake's spam guess
export async function leadSpam(id: string, spam: boolean, back: string) {
  await requireAccess('marketing')
  await db.update(leads).set(spam ? { status: 'spam', updatedAt: new Date() } : { spamGuess: false, updatedAt: new Date() }).where(eq(leads.id, id))
  return go(back, 'ok', spam ? 'Marked as spam' : 'Kept as a real lead')
}

// a note for the team; the client never sees it
export async function leadNote(id: string, back: string, fd: FormData) {
  await requireAccess('marketing')
  await db.update(leads).set({ notes: str(fd, 'notes', 2000) || null, updatedAt: new Date() }).where(eq(leads.id, id))
  return go(back, 'ok', 'Note saved')
}

export async function saveLeadSettings(clientId: string, fd: FormData) {
  await requireLeadSettings()
  const page = str(fd, 'metaPageId').replace(/\D/g, '')
  await db.update(clients).set({ leadsEnabled: fd.get('leadsEnabled') === 'on', leadsInPortal: fd.get('leadsInPortal') === 'on', metaPageId: page || null }).where(eq(clients.id, clientId))
  return go(await leadsPath(clientId), 'ok', 'Lead settings saved')
}

// a fresh secret for the website-form address; forms using the old one stop working
export async function newLeadKey(clientId: string) {
  await requireLeadSettings()
  await db.update(clients).set({ leadKey: randomBytes(18).toString('hex') }).where(eq(clients.id, clientId))
  return go(await leadsPath(clientId), 'ok', 'Lead address ready')
}

// rows pasted from the sheet, already read in the browser; anything imported before is skipped
export async function importLeads(clientId: string, json: string) {
  const me = await requireAccess('marketing')
  const back = await leadsPath(clientId)
  let rows: ImportLead[]
  try { rows = JSON.parse(json) } catch { return go(`${back}/import`, 'err', 'Couldn’t read those rows. Paste them again.') }
  if (!Array.isArray(rows) || !rows.length) return go(`${back}/import`, 'err', 'Nothing to import.')
  if (rows.length > 5000) return go(`${back}/import`, 'err', 'Import at most 5,000 leads at a time.')
  const clean = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const values = rows.map((r) => {
    const fields = Object.fromEntries(Object.entries(r.fields && typeof r.fields === 'object' ? r.fields : {}).slice(0, 30).map(([k, v]) => [String(k).slice(0, 80), String(v).slice(0, 500)]))
    const l = { name: clean(r.name, 200), email: clean(r.email, 200), phone: clean(r.phone, 60), message: clean(r.message, 5000), campaign: clean(r.campaign, 200), fields }
    const at = r.receivedAt ? new Date(r.receivedAt) : null
    return { ...l, clientId, source: typeof r.source === 'string' && r.source in LEAD_SOURCE ? r.source : 'website', receivedAt: at && !isNaN(at.getTime()) ? at : new Date(),
      spamGuess: leadLooksSpam(l), externalId: importHash({ ...r, ...l } as ImportLead), createdBy: me.id }
  })
  const added = await db.insert(leads).values(values).onConflictDoNothing().returning({ id: leads.id })
  const skipped = values.length - added.length
  return go(back + '?m=all', 'ok', `${added.length} imported${skipped ? `, ${skipped} already there` : ''}`)
}

