import { requireClientAccess, requirePage, requireAgencyHub } from '@/lib/perm'
import { Submit } from '@/components/Buttons'
import { TypesFields } from '@/components/TypesFields'
import { saveAccount, saveSettings } from '../../actions'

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
          <label>Logo image address<input name="logo" inputMode="url" defaultValue={client.logoUrl?.startsWith('https://') ? client.logoUrl : ''} placeholder="https://…/logo.png" /><span className="sm font-normal">Blank uses their website’s icon.</span></label>
          <label>Status<select name="active" defaultValue={client.active ? '1' : '0'}><option value="1">Active</option><option value="0">Not active</option></select><span className="sm font-normal">Not active hides the client from the hub: the client lists, dashboards, QA, publishing, reports, the nightly pull and their portal. Nothing is deleted.</span></label>
        </div>
        <div><Submit>Save account</Submit></div>
      </form>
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
