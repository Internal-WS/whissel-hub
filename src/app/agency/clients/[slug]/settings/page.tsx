import { requireClientAccess, requirePage, requireAgencyHub } from '@/lib/perm'
import { Submit } from '@/components/Buttons'
import { TypesFields } from '@/components/TypesFields'
import { saveAccount, saveSettings, uploadLogo, removeLogo } from '../../actions'
import { ClientLogo } from '@/components/ClientLogo'
import { isUploadedLogo } from '@/lib/logo'

export default async function Settings({ params }: { params: Promise<{ slug: string }> }) {
  await requireAgencyHub() // the Agency Hub is super admins only
  await requirePage('clients', 'edit')
  const { slug } = await params
  const { client } = await requireClientAccess(slug)
  const check = (name: string, on: boolean, label: string, hint: string) => (
    <label className="flex items-start gap-3 font-normal"><input type="checkbox" name={name} defaultChecked={on} className="mt-1" /><span><b className="font-semibold">{label}</b><br /><span className="sm">{hint}</span></span></label>
  )
  return (
    <div className="grid gap-4">
      <form action={saveAccount.bind(null, client.id)} className="panel grid gap-4">
        <h2 className="m-0">Account</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Business name<input name="name" required maxLength={120} defaultValue={client.name} /></label>
          <label>Website<input name="website" inputMode="url" defaultValue={client.website ?? ''} /></label>
          <label>Logo image address<input name="logo" inputMode="url" defaultValue={client.logoUrl?.startsWith('https://') ? client.logoUrl : ''} placeholder="https://…/logo.png" /><span className="sm font-normal">{isUploadedLogo(client.logoUrl) ? 'Using the uploaded logo below. Paste an address to use that instead.' : 'Or upload one below. Blank uses their website’s icon.'}</span></label>
          <label>Status<select name="state" defaultValue={client.state}><option value="active">Active</option><option value="paused">Paused</option><option value="lost">Lost</option></select><span className="sm font-normal">Paused or lost: off the main pages (dashboards, QA, publishing, the writing queue, the nightly pull), and the AI stops writing for them. Their pages still open from Paused and lost clients. Nothing is deleted.{client.state !== 'active' && client.stateChangedAt ? ` ${client.state === 'paused' ? 'Paused' : 'Lost'} since ${client.stateChangedAt.toLocaleDateString('en-CA', { timeZone: 'America/Toronto', day: 'numeric', month: 'short', year: 'numeric' })}.` : ''}</span></label>
        </div>
        {check('test', !!client.privateTo, 'Test client: only I can see it', 'Left out of every list, queue, dashboard and page for everyone else, the connector included. Untick to show it to the team.')}
        <div><Submit>Save account</Submit></div>
      </form>
      <section className="panel grid gap-3">
        <h2 className="m-0">Logo</h2>
        <div className="flex flex-wrap items-center gap-4">
          <ClientLogo client={client} size={72} />
          <form action={uploadLogo.bind(null, client.id)} className="flex flex-wrap items-center gap-3">
            <input type="file" name="logoFile" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" required className="w-auto" />
            <Submit>Upload logo</Submit>
          </form>
          {client.logoUrl && <form action={removeLogo.bind(null, client.id)}><Submit className="btn btn-ghost">Remove logo</Submit></form>}
        </div>
        <p className="sm m-0">PNG, JPEG, WebP or GIF, up to 5 MB (not SVG). A square logo on a clear or white background looks best; it’s shrunk to 256px and shows on the hub and their portal.</p>
      </section>
      <form action={saveSettings.bind(null, client.id)} className="panel grid gap-5">
        <h2 className="m-0">Services and approvals</h2>
        <TypesFields value={client.contentTypes} />
        <div className="grid gap-3 sm:grid-cols-3">
          {check('seoApproval', client.seoClientApproval, 'Client approves SEO work', 'Off: work goes live after our QA.')}
          {check('mktApproval', client.marketingClientApproval, 'Client approves marketing', 'Off: creative launches after Diego’s QA.')}
          {check('report', client.reportInPortal, 'Monthly report in their portal', 'Shows running ads and the monthly report.')}
        </div>
        <h3 className="m-0 font-sans text-base font-bold">Ad accounts and photos</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label>Google Ads customer ID<input name="googleAds" defaultValue={client.googleAdsCustomer ?? ''} placeholder="123-456-7890" /></label>
          <label>Meta ad account ID<input name="meta" defaultValue={client.metaAdAccount ?? ''} placeholder="act_ number, digits only" /></label>
          <label>TikTok advertiser ID<input name="tiktok" defaultValue={client.tiktokAdvertiserId ?? ''} /></label>
          <label>Google Drive photo folder<input name="driveFolder" defaultValue={client.driveFolderId ?? ''} placeholder="Folder link or ID" /></label>
        </div>
        <div><Submit>Save settings</Submit></div>
      </form>
    </div>
  )
}
