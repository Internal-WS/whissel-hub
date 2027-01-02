import { seesClient } from '@/lib/hidden'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { clients, leads } from '@/db/schema'
import { getMe, can } from '@/lib/perm'
import { LEAD_SOURCE, leadDay } from '@/lib/leads'

// every lead for a client as a CSV file (team only)
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const me = await getMe()
  if (!can(me, 'marketing')) return new Response('Not allowed', { status: 403 })
  const { slug } = await params
  const c = await db.query.clients.findFirst({ where: eq(clients.slug, slug) })
  if (!c || !seesClient(c, me?.id)) return new Response('Not found', { status: 404 })
  const rows = await db.select().from(leads).where(eq(leads.clientId, c.id)).orderBy(desc(leads.receivedAt))
  const extra = [...new Set(rows.flatMap((l) => Object.keys(l.fields)))]
  // a cell can't start with = + - @ (spreadsheets would run it as a formula)
  const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const csv = [['Date Received', 'Name', 'Email', 'Phone', 'Message', ...extra, 'Source', 'Campaign', 'Status', 'Notes'],
    ...rows.map((l) => [leadDay(l.receivedAt), l.name, l.email, l.phone, l.message, ...extra.map((k) => l.fields[k]), LEAD_SOURCE[l.source] ?? l.source, l.campaign, l.status, l.notes])]
    .map((r) => r.map(cell).join(',')).join('\n')
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${slug}-leads.csv"`, 'Cache-Control': 'no-store' } })
}
