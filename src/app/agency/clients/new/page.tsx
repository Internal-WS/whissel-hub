import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '@/db'
import { pipelineDeals } from '@/db/schema'
import { requirePage } from '@/lib/perm'
import { PageHead } from '@/components/PageHead'
import { Submit } from '@/components/Buttons'
import { TypesFields } from '@/components/TypesFields'
import { createClient } from '../actions'

export default async function NewClient({ searchParams }: { searchParams: Promise<{ deal?: string }> }) {
  await requirePage('clients', 'edit')
  const { deal: dealId } = await searchParams
  const deal = dealId && z.uuid().safeParse(dealId).success ? await db.query.pipelineDeals.findFirst({ where: eq(pipelineDeals.id, dealId) }) : null
  const slug = (deal?.name ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  const types = deal ? [...(deal.services.includes('seo') ? [{ kind: 'blog', target: 4 }, { kind: 'gbp', target: 4 }] : []), ...(deal.services.includes('marketing') ? [{ kind: 'ad' }] : [])] : []
  return (
    <>
      <Link href={deal ? `/agency/pipeline/${deal.id}` : '/agency'} className="crumbs">{deal ? 'Pipeline' : 'All clients'}</Link>
      <PageHead title="Add client" />
      <form action={createClient} className="panel grid gap-5">
        {deal && <><input type="hidden" name="deal" value={deal.id} /><p className="sm -mt-1 mb-0">Adding <b className="text-ink">{deal.name}</b> from the pipeline. They’ll be linked to it once saved.</p></>}
        <div className="grid gap-4 sm:grid-cols-3">
          <label>Business name<input name="name" required maxLength={120} defaultValue={deal?.name} placeholder="e.g. Northside Physio" /></label>
          <label>Website<input name="website" inputMode="url" defaultValue={deal?.website ?? ''} placeholder="northsidephysio.ca" /></label>
          <label>Web address name<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" defaultValue={slug} placeholder="northside-physio" /><span className="sm font-normal">Lowercase letters, numbers and dashes. Used in links.</span></label>
        </div>
        <TypesFields value={types} />
        <div className="flex gap-2.5"><Submit>Add client</Submit><Link className="btn" href={deal ? `/agency/pipeline/${deal.id}` : '/agency'}>Cancel</Link></div>
        {!deal && <p className="sm m-0">New clients start in the Onboarding stage of the pipeline, so they stay off the dashboards until they’re set up.</p>}
      </form>
    </>
  )
}
