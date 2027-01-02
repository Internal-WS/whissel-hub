import Link from 'next/link'
import { and, count, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { clients, contentImages, contentItems, statusLog, tasks } from '@/db/schema'
import { requireAgency, can, itemRights, isSuperAdmin } from '@/lib/perm'
import { queue, seoClients, team } from '@/lib/seoData'
import { flows, writersOf } from '@/lib/workflow'
import { flowOf, stepOf, ownsStep } from '@/lib/flow'
import { docsAt } from '@/lib/docflow'
import { missingForQa } from '@/lib/firstDraft'
import { WRITER_KINDS } from '@/lib/aiWriter'
import { FIXES, addMonths, cap, normKw, toPeriod, hasIntent, itemHref, itemName, monthLabel, personName, thisMonth, typeOne, typesFor } from '@/lib/seo'
import { PageHead } from '@/components/PageHead'
import { ByMonth } from '@/components/QueueTable'
import { QaQueue, type QaSP } from '@/views/QaQueue'
import { ClientLogo } from '@/components/ClientLogo'
import { IntentSelect } from '@/components/IntentSelect'
import { approveIds } from '@/actions/aiWriter'
import { addTopics, addFromStrategy } from '@/actions/plan'
import { photosAndSend, photosFromSite } from '@/actions/work'
import { scanPage, sitePage, type SiteImage } from '@/lib/siteImages'
import { LinkError } from '@/lib/remoteImage'
import { loadLibrary } from '@/lib/libraryData'
import { strategyToPlan } from '@/lib/docflow'
import { strategyKeywords } from '@/lib/strategyKeywords'
import { PickCount } from '@/components/PickCount'
import { MyTasks } from '@/views/Tasks'
import { hiddenIds, notHidden } from '@/lib/hidden'

// My work: everything waiting on the signed-in person, across clients, each part shown only with the page access it needs:
// images needed (the AI's drafts waiting for a photo), fixes (work QA or the client sent back, and drafts stuck for anything else), QA steps they own (deliverables,
// strategies, monthly reports), planning (Content calendar: Edit): what each client is still missing next month, with an add
// row per type, and sign-off (Content calendar: Sign off), the final send-off: the planned keywords to tick and send to
// Ready to write (the AI queue on Automations), with a blog's search intent picked in the row.
// Super admins also get their own task board (tasks are super admins only). A tile per part; the chosen one (?show=) opens
// its list below, by default the first with something in it.
export default async function MyWork({ searchParams }: { searchParams: Promise<{ show?: string; pick?: string; type?: string; site?: string } & QaSP> }) {
  const sp = await searchParams
  const me = await requireAgency()
  const fl = await flows()
  const people = await team()
  const who = (id: string | null) => personName(people.find((p) => p.id === id)) || 'Someone'
  const now = thisMonth()

  // ── fixes: nothing is written by hand (the AI writes as whoever signed the keyword off), so everyone who may edit that
  // kind sees all of it: work QA or the client sent back, and drafts stuck at Writing
  const writes = can(me, 'content', 'edit') || can(me, 'gbp', 'edit')
  const fixes = (writes ? await queue([...FIXES]) : []).filter((r) => itemRights(me, r.kind, r.status).edit)
  const sentBack = new Map<string, string>()
  if (fixes.length) {
    const log = await db.select({ itemId: statusLog.itemId, byUser: statusLog.byUser }).from(statusLog)
      .where(and(inArray(statusLog.itemId, fixes.map((r) => r.id)), inArray(statusLog.toStatus, FIXES), eq(statusLog.undone, false))).orderBy(desc(statusLog.id))
    for (const e of log) if (!sentBack.has(e.itemId)) sentBack.set(e.itemId, e.byUser ? who(e.byUser) : '')
  }
  // drafts stuck at Writing: nothing is written by hand, so these are the AI's (API writer or connector) that couldn't go
  // on to QA1, usually for want of a library photo; anyone who may edit that kind sees all of them, whoever started it
  const drafts = writes ? (await db.select({
    id: contentItems.id, kind: contentItems.kind, status: contentItems.status, keyword: contentItems.keyword, title: contentItems.title, body: contentItems.body, period: contentItems.period, slot: contentItems.slot,
    content: sql<string>`left(coalesce(${contentItems.content}, ''), 1)`, h1: contentItems.h1, metaTitle: contentItems.metaTitle, metaDescription: contentItems.metaDescription, urlSlug: contentItems.urlSlug, liveUrl: contentItems.liveUrl,
    clientName: clients.name, contentTypes: clients.contentTypes,
  }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
    .where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()), eq(contentItems.status, 'drafting')))
    .orderBy(contentItems.period, clients.name)).filter((r) => itemRights(me, r.kind, r.status).edit) : []
  const photos = new Map((drafts.length ? await db.select({ itemId: contentImages.itemId, n: count() }).from(contentImages).where(inArray(contentImages.itemId, drafts.map((r) => r.id))).groupBy(contentImages.itemId) : []).map((x) => [x.itemId, x.n]))
  const needs = (r: (typeof drafts)[number]) => [...(photos.get(r.id) || r.kind === 'refresh' ? [] : ['a photo']), ...missingForQa(r)]

  // the deliverables in some statuses that also meet a condition, as QA-page rows (active clients only)
  const pick = async (statuses: string[], ...where: (SQL | undefined)[]) => {
    const ids = new Set((await db.select({ id: contentItems.id }).from(contentItems).innerJoin(clients, eq(clients.id, contentItems.clientId))
      .where(and(eq(clients.active, true), notHidden(clients.id, await hiddenIds()), inArray(contentItems.status, statuses), ...where))).map((r) => r.id))
    return ids.size ? (await queue(statuses)).filter((r) => ids.has(r.id)) : []
  }

  // ── QA steps they own (QA: Sign off and one of the step's people), deliverables and strategies / monthly reports
  const seesQa = can(me, 'qa'), signs = can(me, 'qa', 'signoff')
  const inQa = seesQa ? await queue(['peer_qa', 'internal_qa', 'final_qa']) : []
  const qaWriters = await writersOf(inQa.map((r) => r.id), fl)
  const myQa = !signs ? [] : inQa.filter((r) => { const f = flowOf(fl, r), st = f && stepOf(f, r.status); return !!st && ownsStep(me, st, qaWriters.get(r.id) ?? null) })
  const myDocs = signs ? (await docsAt(['peer_qa', 'internal_qa', 'final_qa'])).filter((d) => {
    if (!can(me, d.subject === 'strategy' ? 'strategy' : 'reports')) return false
    const f = flowOf(fl, d), st = f && stepOf(f, d.status)
    return !!st && ownsStep(me, st, d.submittedBy)
  }) : []

  // ── keywords to review this month and next, and flagged ones from any month (Content calendar: Sign off)
  const approves = can(me, 'calendar', 'signoff')
  const review = approves ? await pick(['planned'], inArray(contentItems.kind, WRITER_KINDS),
    or(and(inArray(contentItems.period, [now, addMonths(now, 1)]), or(isNull(contentItems.content), eq(contentItems.content, ''))), eq(contentItems.aiStatus, 'flagged'))) : []
  const extra = new Map(review.length ? (await db.select({ id: contentItems.id, aiStatus: contentItems.aiStatus, aiNote: contentItems.aiNote, intent: contentItems.intent }).from(contentItems)
    .where(inArray(contentItems.id, review.map((r) => r.id)))).map((r) => [r.id, r]) : [])

  // clients short of keywords next month, by type (GBP posts included), for the planning tile (Content calendar: Edit,
  // like the plan's add row; adding also needs Edit on that kind, checked in addTopics)
  const plans = can(me, 'calendar', 'edit')
  const nextM = addMonths(now, 1)
  const planClients = plans ? (await seoClients()).clients : []
  const nextCounts = planClients.length ? await db.select({ clientId: contentItems.clientId, kind: contentItems.kind, n: count() }).from(contentItems)
    .where(and(inArray(contentItems.clientId, planClients.map((c) => c.id)), eq(contentItems.period, nextM))).groupBy(contentItems.clientId, contentItems.kind) : []
  const gaps = planClients.map((c) => ({
    id: c.id, slug: c.slug, name: c.name, logoUrl: c.logoUrl, website: c.website,
    short: typesFor(c, 'seo').map((t) => ({ ...t, n: nextCounts.find((x) => x.clientId === c.id && x.kind === t.kind)?.n ?? 0 }))
      .filter((t) => t.target && t.n < t.target && itemRights(me, t.kind, 'planned').edit),
  })).filter((g) => g.short.length)
  const missing = gaps.reduce((n, g) => n + g.short.reduce((m, t) => m + (t.target! - t.n), 0), 0)

  // Planning's pop-up (?pick=<clientId>.<kind>): only for a client and type still short next month. It lists that type's
  // strategy keywords the client doesn't have yet (the calendar's own for that month ticked) with a live "N of M selected",
  // or, when the strategy has none left (or ?type=1, or GBP posts), boxes to type them. Saving adds them as Planned and
  // comes back here, where the line goes once the type reaches its target. The actions check access again.
  const [pickClient, pickKind] = (sp.show === 'plan' ? sp.pick ?? '' : '').split('.')
  const pg = gaps.find((g) => g.id === pickClient), pt = pg?.short.find((t) => t.kind === pickKind)
  let popup: React.ReactNode = null
  if (pg && pt) {
    const need = pt.target! - pt.n, back = '/seo/work?show=plan', open = `${back}&pick=${pg.id}.${pt.kind}`
    const gbp = pt.kind === 'gbp'
    const plan = gbp ? null : await strategyToPlan(pg.id)
    const have = plan ? new Set((await db.select({ k: contentItems.keyword }).from(contentItems).where(eq(contentItems.clientId, pg.id))).map((r) => normKw(r.k))) : new Set<string>()
    const list = plan ? strategyKeywords(plan.sections, toPeriod(plan.at?.toISOString()) ?? now).filter((k) => k.kind === pt.kind && !have.has(k.key))
      .sort((a, b) => Number(b.month === nextM) - Number(a.month === nextM) || (a.month ?? '9').localeCompare(b.month ?? '9')) : []
    const typing = gbp || !list.length || sp.type === '1', form = `pick-${pg.id}-${pt.kind}`
    popup = (
      <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="pick-title">
        <div className="panel grid max-h-[85vh] w-full max-w-3xl grid-rows-[auto_1fr_auto] gap-3 overflow-hidden p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <ClientLogo client={{ name: pg.name, logoUrl: pg.logoUrl, website: pg.website }} size={28} />
            <div className="grid">
              <b id="pick-title" className="font-display text-[22px] font-normal">{pg.name} · {pt.label}</b>
              <span className="sm">{monthLabel(nextM)}: {pt.n} of {pt.target} planned, {need} to {typing ? 'add' : 'choose'}</span>
            </div>
            {!typing && <span className="ml-auto"><PickCount form={form} need={need} /></span>}
          </div>
          {typing ? (
            <form id={form} action={addTopics.bind(null, pg.id, pt.kind, back)} className="grid content-start gap-2 overflow-auto px-5">
              <input type="hidden" name="month" value={nextM.slice(0, 7)} />
              <p className="sm m-0">{gbp ? `Type ${need} post ${need === 1 ? 'idea' : 'ideas'}, one per line.` : list.length ? `Type ${need} ${need === 1 ? 'keyword' : 'keywords'}, one per line.` : `${pg.name}’s strategy has no ${pt.label.toLowerCase()} left to choose from. Type ${need} ${need === 1 ? 'keyword' : 'keywords'}, one per line.`}{!gbp && ' Add a working title after a | if you like.'}</p>
              <textarea name="lines" required rows={Math.min(Math.max(need, 3), 12)} placeholder={gbp ? 'A post idea' : 'keyword | working title'} aria-label={`${pt.label} for ${monthLabel(nextM)}, one per line`} className="text-[13px]" />
              {hasIntent(pt.kind) && <label className="sm grid max-w-xs gap-1">Search intent (for all of them)<select name="intent" defaultValue="" className="min-h-0 py-1 text-[13px]"><option value="">Choose later</option><option value="informational">Informational</option><option value="commercial">Commercial</option><option value="transactional">Transactional</option><option value="navigational">Navigational</option></select></label>}
            </form>
          ) : (
            <form id={form} action={addFromStrategy.bind(null, pg.id, nextM.slice(0, 7), back)} className="overflow-auto px-1.5">
              <table className="table text-[13px]">
                <thead><tr><th className="w-8" /><th>Keyword</th><th>Page</th><th>In the calendar</th></tr></thead>
                <tbody>{list.map((k) => (
                  <tr key={k.key}>
                    <td><input type="checkbox" name="pick" value={k.key} defaultChecked={k.month === nextM} aria-label={`Choose ${k.keyword}`} /></td>
                    <td className="break-words"><b>{k.keyword}</b>{k.live ? <span className="sm"> · refresh</span> : ''}</td>
                    <td className="break-words">{k.title ?? ''}</td>
                    <td className="sm whitespace-nowrap">{k.month ? monthLabel(k.month) : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            {!typing && <Link href={`${open}&type=1`} className="sm text-orange-soft">Not in the strategy? Type them</Link>}
            {typing && !gbp && list.length > 0 && <Link href={open} className="sm text-orange-soft">Choose from the strategy</Link>}
            <span className="ml-auto flex gap-2"><Link href={back} className="btn btn-sm btn-ghost">Cancel</Link><button form={form} className="btn btn-primary btn-sm">Save</button></span>
          </div>
        </div>
      </div>
    )
  }

  const admin = isSuperAdmin(me)
  const openTasks = admin ? (await db.select({ n: count() }).from(tasks).where(and(eq(tasks.assigneeId, me.id), ne(tasks.status, 'done'))))[0]?.n ?? 0 : 0
  const nQa = myQa.length + myDocs.length
  // a stuck draft that needs a photo goes under Images needed; stuck for anything else, under Fixes needed
  const noPhoto = (r: (typeof drafts)[number]) => !photos.get(r.id) && r.kind !== 'refresh'
  // approved work with no publish date (Publishing: Edit sets dates) is a fix too
  const dates = can(me, 'publishing', 'edit')
  const noDate = dates ? await pick(['approved'], isNull(contentItems.publishDate)) : []
  const nImg = drafts.filter(noPhoto).length, nFix = fixes.length + drafts.length - nImg + noDate.length
  const total = nImg + nFix + nQa + review.length + missing

  // the count tiles, one per part the person can use, in the order work moves through the hub: plan the keywords, sign
  // them off, images for the AI's drafts, QA, then fixes; tasks last. Each opens its list below
  const tiles: [string, string, number, string?][] = [
    ...(plans ? [['plan', 'Planning', missing]] as [string, string, number][] : []),
    ...(approves ? [['review', 'Send to writing', review.length]] as [string, string, number][] : []),
    ...(writes ? [['images', 'Images needed', nImg]] as [string, string, number][] : []),
    ...(seesQa ? [signs ? ['qa', 'QA for you', nQa] : ['qa', 'In QA', inQa.length]] as [string, string, number][] : []),
    ...(writes || dates ? [['fixes', 'Fixes needed', nFix, 'text-red']] as [string, string, number, string?][] : []),
    ...(admin ? [['tasks', 'Your open tasks', openTasks]] as [string, string, number][] : []),
  ]

  // what each tile opens below it: every deliverable, a box per month, grouped by client (like the QA page)
  const draftIds = new Set(drafts.map((r) => r.id))
  const draftRows = drafts.length ? (await queue(['drafting'])).filter((r) => draftIds.has(r.id)).map((r) => { const d = drafts.find((x) => x.id === r.id)!, need = needs(d); return { ...r, note: need.length ? `Needs ${need.join(', ')}` : 'Ready to send to QA1' } }) : []
  const imgIds = new Set(drafts.filter(noPhoto).map((r) => r.id))
  const imgRows = draftRows.filter((r) => imgIds.has(r.id)), stuckRows = draftRows.filter((r) => !imgIds.has(r.id))

  // Images needed's pop-up (?show=images&pick=<itemId>): the client's library to tick photos from, with a live count;
  // Save adds them and sends the draft to QA1 (photosAndSend), so it leaves the list
  const pickImg = sp.show === 'images' ? imgRows.find((r) => r.id === sp.pick) : undefined
  let imgPopup: React.ReactNode = null
  if (pickImg) {
    const lib = await loadLibrary(pickImg.clientId, { team: true, meId: me.id })
    const form = `photo-${pickImg.id}`, back = '/seo/work?show=images', here = `${back}&pick=${pickImg.id}`
    // Live site tab (?site=…): the photos on a page of the client's own website, read now (src/lib/siteImages.ts)
    const fromSite = sp.site !== undefined, addsToLib = can(me, 'images', 'edit')
    const live = drafts.find((d) => d.id === pickImg.id)?.liveUrl
    const page = fromSite ? sitePage(sp.site || live, pickImg.website) : null
    let found: SiteImage[] = [], siteErr = page && 'error' in page ? page.error : ''
    if (page && 'url' in page && addsToLib) {
      try { found = await scanPage(page.url) } catch (e) { siteErr = e instanceof LinkError ? e.message : 'The page couldn’t be read.' }
      if (!siteErr && !found.length) siteErr = 'No photos found on that page. Try another page of the site.'
    }
    const tabs = (
      <div className="seg ml-auto">
        <Link href={here} scroll={false} aria-current={fromSite ? undefined : 'page'}>Library</Link>
        <Link href={`${here}&site=`} scroll={false} aria-current={fromSite ? 'page' : undefined}>Live site</Link>
      </div>
    )
    const siteForm = `site-${pickImg.id}`
    imgPopup = (
      <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="img-title">
        <div className="panel grid max-h-[85vh] w-full max-w-4xl grid-rows-[auto_1fr_auto] gap-3 overflow-hidden p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <ClientLogo client={{ name: pickImg.clientName, logoUrl: pickImg.logoUrl, website: pickImg.website }} size={28} />
            <div className="grid">
              <b id="img-title" className="font-display text-[22px] font-normal">{itemName(pickImg)}</b>
              <span className="sm">{pickImg.clientName} · {cap(typeOne({ contentTypes: pickImg.contentTypes }, pickImg.kind))} · {monthLabel(pickImg.period)}</span>
            </div>
            {tabs}
            {!fromSite && lib.photos.length > 0 && <PickCount form={form} need={1} />}
            {fromSite && found.length > 0 && <PickCount form={siteForm} need={1} />}
          </div>
          {fromSite ? (
            <div className="grid content-start gap-3 overflow-auto px-5">
              <form className="flex flex-wrap items-center gap-2" action="/seo/work">
                <input type="hidden" name="show" value="images" /><input type="hidden" name="pick" value={pickImg.id} />
                <input name="site" defaultValue={page && 'url' in page ? page.url : ''} placeholder={pickImg.website ?? 'https://…'} aria-label="Page on the client’s site" className="min-w-0 flex-1" />
                <button className="btn btn-sm btn-ghost">Read page</button>
              </form>
              {!addsToLib ? <p className="m-0 text-[14px]">Bringing photos in from the site needs Image library: Edit.</p>
                : siteErr ? <p className="m-0 text-[14px] text-amber">{siteErr}</p> : (
                <form id={siteForm} action={photosFromSite.bind(null, pickImg.id)}>
                  <input type="hidden" name="page" value={page && 'url' in page ? page.url : ''} />
                  <div className="lib-grid lib-grid-sm pb-2">{found.map((ph) => (
                    <label key={ph.url} className="grid cursor-pointer gap-1">
                      <input type="checkbox" name="pick" value={ph.url} className="peer sr-only" />
                      <span className="lib-thumb peer-checked:border-orange peer-checked:ring-2 peer-checked:ring-orange peer-focus-visible:ring-2 peer-focus-visible:ring-orange"><img src={ph.url} alt={ph.alt ?? ''} loading="lazy" referrerPolicy="no-referrer" /></span>
                      <span className="sm truncate">{ph.alt || decodeURIComponent(new URL(ph.url).pathname.split('/').pop() ?? '')}</span>
                    </label>
                  ))}</div>
                </form>
              )}
              <p className="sm m-0 pb-3">{live ? 'Starts on the page’s live URL.' : 'Starts on the home page.'} Paste another page of {pickImg.website ?? 'their site'} to read it. Ticked photos are saved in the library (tagged Website), at most 10 at a time.</p>
            </div>
          ) : lib.photos.length ? (
            <form id={form} action={photosAndSend.bind(null, pickImg.id)} className="overflow-auto px-5">
              <div className="lib-grid lib-grid-sm pb-2">{lib.photos.map((ph) => (
                <label key={ph.id} className="grid cursor-pointer gap-1">
                  <input type="checkbox" name="pick" value={ph.id} className="peer sr-only" />
                  <span className="lib-thumb peer-checked:border-orange peer-checked:ring-2 peer-checked:ring-orange peer-focus-visible:ring-2 peer-focus-visible:ring-orange"><img src={ph.preview} alt={ph.alt || ph.description || ph.originalName} loading="lazy" /></span>
                  <span className="sm truncate">{ph.description || ph.originalName}</span>
                </label>
              ))}</div>
            </form>
          ) : <p className="m-0 px-5 text-[14px]">{pickImg.clientName}’s library has no photos yet. Try the Live site tab, or add some on the client’s Images tab.</p>}
          <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
            <Link href={`/seo/clients/${pickImg.clientSlug}/images`} className="sm text-orange-soft">Open {pickImg.clientName}’s library →</Link>
            <span className="ml-auto flex gap-2"><Link href={back} scroll={false} className="btn btn-sm btn-ghost">Cancel</Link>{!fromSite && lib.photos.length > 0 && <button form={form} className="btn btn-primary btn-sm">Save and send to QA1</button>}{fromSite && found.length > 0 && <button form={siteForm} className="btn btn-primary btn-sm">Save and send to QA1</button>}</span>
          </div>
        </div>
      </div>
    )
  }
  const panels: Record<string, React.ReactNode> = {
    images: nImg ? <>
      <Hint>The AI’s drafts waiting for a photo: none in the client’s library matched their tags. Choose one from the library or the client’s live site and it goes on to QA1.</Hint>
      <div className="grid gap-4">{[...new Map(imgRows.map((r) => [r.clientId, r])).values()].map((c) => {
        const rows = imgRows.filter((r) => r.clientId === c.clientId)
        return (
          <section key={c.clientId} className="panel p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <ClientLogo client={{ name: c.clientName, logoUrl: c.logoUrl, website: c.website }} size={28} />
              <b className="font-display text-[22px] font-normal">{c.clientName}</b><span className="pill">{rows.length}</span>
              <Link href={`/seo/clients/${c.clientSlug}/images`} className="sm ml-auto text-orange-soft">Library →</Link>
            </div>
            <div className="divide-y divide-line">{rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5">
                <Link href={itemHref(r)} className="min-w-0 flex-1 truncate font-semibold no-underline hover:underline">{itemName(r)}</Link>
                <span className="sm whitespace-nowrap">{cap(typeOne({ contentTypes: r.contentTypes }, r.kind))} · {monthLabel(r.period)}</span>
                <Link href={`/seo/work?show=images&pick=${r.id}`} scroll={false} className="btn btn-sm btn-primary">Choose photo</Link>
              </div>
            ))}</div>
          </section>
        ) })}</div>
    </> : null,
    fixes: nFix ? <><Hint>Sent back by QA or the client, a draft the AI couldn’t send to QA1 for something other than a photo, or approved work with no publish date. Open one, fix what its note says and send it on (dates are set on Publishing).</Hint><ByMonth rows={[
      ...fixes.map((r) => ({ ...r, note: sentBack.get(r.id) ? `Sent back by ${sentBack.get(r.id)}` : 'Sent back' })),
      ...stuckRows.map((r) => ({ ...r, note: `Stuck at Writing · ${r.note}` })),
      ...noDate.map((r) => ({ ...r, note: 'Approved · needs a publish date' })),
    ]} showStage run="" /></> : null,
    qa: <QaQueue me={me} sp={sp} />,
    plan: plans ? <>
      <Hint action={<Link href="/seo/plan/strategy" className="btn btn-sm btn-ghost">Strategy checklist</Link>}>
        What each client still needs in {monthLabel(nextM)}. Choose the missing ones from the strategy (or type them); they go in as Planned, ready to send to writing.
      </Hint>
      {gaps.length ? <div className="grid gap-4">{gaps.map((g) => (
        <section key={g.id} className="panel p-0">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <ClientLogo client={{ name: g.name, logoUrl: g.logoUrl, website: g.website }} size={28} />
            <b className="font-display text-[22px] font-normal">{g.name}</b>
            <span className="pill">{g.short.reduce((m, t) => m + (t.target! - t.n), 0)} missing</span>
            <Link href={`/seo/plan?c=${g.slug}&t=${g.short[0].kind}`} className="sm ml-auto text-orange-soft">Open the plan →</Link>
          </div>
          <div className="divide-y divide-line">{g.short.map((t) => {
            const need = t.target! - t.n
            return (
              <div key={t.kind} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <b className="text-sm">{t.label}</b>
                <span className="sm">{t.n} of {t.target} planned · {need} to add</span>
                <span aria-hidden className="h-1.5 w-32 overflow-hidden rounded-full bg-line"><span className="block h-full bg-grad" style={{ width: `${Math.round((t.n / t.target!) * 100)}%` }} /></span>
                <Link href={`/seo/work?show=plan&pick=${g.id}.${t.kind}`} scroll={false} className="btn btn-sm btn-primary ml-auto">{t.kind === 'gbp' ? `Add ${need}` : `Choose ${need}`}</Link>
              </div>
            ) })}</div>
        </section>
      ))}</div> : <div className="panel text-center text-muted">Every client has its keywords for {monthLabel(nextM)}.</div>}
    </> : null,
    review: approves ? <>
      <Hint action={<Link href="/seo/plan" className="btn btn-sm">Plan →</Link>}>
        The final send-off: tick the planned keywords to write and send them to Ready to write. They go to the AI queue on Automations.
      </Hint>
      <p className="sm mb-3">This month and next, plus any the AI flagged. Blogs need their search intent before they can go.</p>
      {review.length ? <div className="grid gap-4">{[...new Map(review.map((r) => [r.clientId, r])).values()].map((c) => {
        const rows = review.filter((r) => r.clientId === c.clientId).sort((a, b) => (a.period ?? '').localeCompare(b.period ?? '') || a.kind.localeCompare(b.kind))
        const form = `send-${c.clientId}`
        return (
          <section key={c.clientId} className="panel p-0">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
              <ClientLogo client={{ name: c.clientName, logoUrl: c.logoUrl, website: c.website }} size={28} />
              <b className="font-display text-[22px] font-normal">{c.clientName}</b><span className="pill">{rows.length}</span>
              <Link href={`/seo/plan?c=${c.clientSlug}`} className="sm ml-auto text-orange-soft">Open the plan →</Link>
              <form id={form} action={approveIds.bind(null, c.clientId, '/seo/work?show=review')}><button className="btn btn-primary btn-sm">Send ticked to Ready to write</button></form>
            </div>
            <div className="overflow-x-auto p-1.5"><table className="table">
              <thead><tr><th className="w-8" /><th>Keyword</th><th>Type</th><th>Month</th><th>Intent</th></tr></thead>
              <tbody>{rows.map((r) => { const x = extra.get(r.id), flagged = x?.aiStatus === 'flagged', needsIntent = hasIntent(r.kind) && !x?.intent
                return (
                  <tr key={r.id}>
                    <td>{!flagged && <input type="checkbox" form={form} name="ids" value={r.id} aria-label={`Ready to write: ${itemName(r)}`} />}</td>
                    <td className="max-w-md"><Link href={itemHref(r)} className="font-semibold no-underline hover:underline">{itemName(r)}</Link>
                      {flagged && <p className="mt-1 mb-0 line-clamp-3 text-xs text-amber">Flagged by the AI{x?.aiNote ? `: ${x.aiNote}` : ''} Retry it on Automations, or change the keyword.</p>}</td>
                    <td className="sm whitespace-nowrap">{cap(typeOne({ contentTypes: r.contentTypes }, r.kind))}</td>
                    <td className="sm whitespace-nowrap">{monthLabel(r.period)}</td>
                    <td>{hasIntent(r.kind) ? <IntentSelect id={r.id} value={x?.intent ?? null} label={itemName(r)} /> : <span className="sm">—</span>}{needsIntent && !flagged && <span className="sr-only">Needs a search intent</span>}</td>
                  </tr>
                ) })}</tbody>
            </table></div>
          </section>
        ) })}</div> : <div className="panel text-center text-muted">Nothing waiting for sign-off this month or next.</div>}
    </> : null,
    tasks: admin ? <>
      <Hint action={<span className="flex gap-2"><Link href="/seo/tasks?new=1" className="btn btn-sm">+ New task</Link><Link href="/seo/tasks" className="btn btn-sm btn-ghost">Task board →</Link></span>}>Only super admins see this.</Hint>
      <MyTasks meId={me.id} />
    </> : null,
  }
  // the open tile: the one asked for, else the first with something in it (tasks last)
  // opens by default: fixes sent back if there are any (the most urgent), else the first tile in the flow with something in it
  const open = tiles.find(([id]) => id === sp.show)?.[0] ?? (nFix ? 'fixes' : null) ?? tiles.find(([id, , n]) => n && id !== 'tasks')?.[0] ?? (admin ? 'tasks' : tiles[0]?.[0])
  const current = tiles.find(([id]) => id === open)

  return (
    <>
      <PageHead title="My work"><span className="sm">{total ? `${total} waiting on you` : 'Nothing waiting on you'}</span></PageHead>
      {tiles.length > 0 && (
        <nav aria-label="What’s waiting" className="mb-6 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3">
          {tiles.map(([id, label, n, tone]) => (
            <Link key={id} href={`/seo/work?show=${id}`} scroll={false} aria-current={id === open ? 'page' : undefined}
              className={`stat ${id === open ? 'ring-2 ring-orange' : n ? '' : 'opacity-50'}`}><span>{label}</span><b className={n ? tone ?? '' : ''}>{n}</b></Link>
          ))}
        </nav>
      )}
      {current && (
        <section aria-label={current[1]}>
          <h2 className="mb-3 text-[26px]">{current[1]} <span className={`pill ${current[3] === 'text-red' && current[2] ? 'pill-red' : ''}`}>{current[2]}</span></h2>
          {panels[current[0]] ?? <div className="panel text-center text-muted">Nothing here right now.</div>}
        </section>
      )}
      {!tiles.length && <div className="panel text-center text-muted">Nothing is waiting on you right now.</div>}
      {popup}
      {imgPopup}
    </>
  )
}

// the line under the open tile's title, with its page's button
function Hint({ action, children }: { action?: React.ReactNode; children: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><p className="sm m-0">{children}</p>{action}</div>
}
