import Link from 'next/link'
import { requireClientAccess, requirePage } from '@/lib/perm'
import { ago, isMkt, shortUrl } from '@/lib/format'
import { Submit } from '@/components/Buttons'
import { saveSources } from '../../actions'

export default async function Connections({ params }: { params: Promise<{ slug: string }> }) {
  await requirePage('analytics', 'edit')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const mkt = client.contentTypes.some((t) => isMkt(t.kind))
  const rows: [string, string | null, string][] = [
    ['Search Console', client.gscSite, 'Not linked'], ['Google Analytics 4', client.ga4Property, 'Not linked'], ['AIclicks', client.aiclicksDomain && 'Linked', 'Not linked'],
    ['Google Business Profile', client.gbpLocations.length ? `${client.gbpLocations.length} location${client.gbpLocations.length > 1 ? 's' : ''}` : null, 'Not linked'],
    ['Google Ads', client.googleAdsCustomer && client.googleAdsCustomer.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3'), mkt ? 'Not linked' : 'Not needed (no marketing)'],
    ['Meta Ads', client.metaAdAccount, mkt ? 'Not linked' : 'Not needed (no marketing)'], ['TikTok Ads', client.tiktokAdvertiserId, 'Not linked'],
    ['Google Drive photos', client.driveFolderId && 'Folder linked', 'Not linked: photos are kept in the hub'],
  ]
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <form action={saveSources.bind(null, client.id)} className="panel grid gap-4">
        <h2 className="m-0">SEO numbers</h2>
        <p className="sm -mt-2 mb-0">Search Console, Google Analytics, Business Profile and AIclicks feed the client dashboard and the Agency Hub analytics.</p>
        <label>Search Console property<input name="gsc" defaultValue={client.gscSite ?? ''} placeholder={`sc-domain:${shortUrl(client.website).split('/')[0] || 'example.com'}`} /></label>
        <label>GA4 property ID<input name="ga4" inputMode="numeric" defaultValue={client.ga4Property ?? ''} placeholder="e.g. 312345678" /></label>
        <label>Google Business Profile locations<textarea name="gbp" rows={Math.max(2, client.gbpLocations.length)} defaultValue={client.gbpLocations.join('\n')} placeholder="accounts/123/locations/456" /><span className="sm">One per line. <code>pnpm gbp:locations</code> lists the ones the hub can reach.</span></label>
        <label>AIclicks brand<input name="aiclicks" defaultValue={client.aiclicksDomain ?? ''} placeholder="Brand ID in AIclicks" /></label>
        <div><Submit>Save</Submit></div>
        <p className="sm m-0">{client.analyticsSyncedAt ? `Last pulled ${ago(client.analyticsSyncedAt)}.` : 'Not pulled yet.'}{client.analyticsError && <span className="text-red"> {client.analyticsError}</span>}</p>
      </form>
      <section className="panel">
        <h2>Everything linked</h2>
        <ul className="m-0 grid list-none gap-2 p-0">
          {rows.map(([label, val, help]) => (
            <li key={label} className="flex min-h-12 items-center gap-3 rounded-lg bg-panel-2 px-3 py-2">
              <span className={`grid size-5.5 flex-none place-items-center rounded-full text-xs font-extrabold ${val ? 'bg-green-bg text-green' : 'bg-amber-bg text-amber'}`}>{val ? '✓' : '!'}</span>
              <div className="grid"><b className="text-sm">{label}</b><span className="text-xs text-muted">{val || help}</span></div>
            </li>
          ))}
        </ul>
        <p className="sm mt-3 mb-0">Ad accounts and the Drive folder are set on <Link href={`/agency/clients/${slug}/settings`}>Settings</Link>.{client.adsSyncedAt ? ` Ads last pulled ${ago(client.adsSyncedAt)}.` : ''}{client.adsError && <span className="text-red"> {client.adsError}</span>}</p>
      </section>
    </div>
  )
}
