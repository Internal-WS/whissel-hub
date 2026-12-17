import { seoClient } from '@/lib/seoData'
import { importLeads } from '@/actions/leads'
import { ImportForm } from './ImportForm'
import { requirePage } from '@/lib/perm'

export default async function ImportLeads({ params }: { params: Promise<{ slug: string }> }) {
  await requirePage('marketing')
  const { slug } = await params
  const client = await seoClient(slug), back = `/marketing/clients/${slug}/leads`
  return (
    <section className="panel max-w-4xl">
      <h2>Import leads</h2>
      <p className="sm mb-4">In the lead tracker sheet, open {client.name}’s tab, select everything including the header row (Date Received, Name, Email…), copy, and paste it here. A CSV file works too. Leads already imported are skipped.</p>
      <ImportForm action={importLeads.bind(null, client.id)} back={back} />
    </section>
  )
}
