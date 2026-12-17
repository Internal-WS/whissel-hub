import Link from 'next/link'
import { notFound } from 'next/navigation'
import { seoClient } from '@/lib/seoData'
import { HUB_BASE, PATH_KIND, typesFor, addMonths, thisMonth, type Hub } from '@/lib/seo'
import { ItemFields } from '@/components/ItemFields'
import { Submit } from '@/components/Buttons'
import { createItem } from '@/actions/work'
import { requirePage, hubPage, itemPage } from '@/lib/perm'
import { flows } from '@/lib/workflow'
import { flowChoices } from '@/lib/flow'

export async function NewItem({ hub, slug, type }: { hub: Hub; slug: string; type: string }) {
  const kind = PATH_KIND[type]
  if (!kind) notFound()
  await requirePage(hubPage(hub, itemPage(kind)), 'edit')
  const client = await seoClient(slug)
  const t = typesFor(client, hub).find((x) => x.kind === kind)
  if (!t) notFound()
  const choices = flowChoices(await flows(), kind).map((f) => ({ key: f.key, name: f.name }))
  return (
    <div className="max-w-3xl">
      <h2 className="mb-4 text-[32px]">Add {t.one}</h2>
      <form action={createItem.bind(null, client.id, kind)} className="panel grid gap-4">
        <ItemFields kind={kind} i={{ period: addMonths(thisMonth(), 1) }} clientId={client.id} workflows={choices} />
        <div className="flex gap-2"><Submit>Add {t.one}</Submit><Link href={`${HUB_BASE[hub]}/clients/${slug}/${type}`} className="btn">Cancel</Link></div>
      </form>
    </div>
  )
}
