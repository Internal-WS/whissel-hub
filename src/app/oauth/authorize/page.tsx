// The page someone sees when they connect Claude or Grok to the hub: signed in on the hub itself (never in the app), they
// see which app, where it sends them back to, and what it can do, and press Allow or Cancel (./decide). src/lib/oauth.ts
// checks the request; the connector's tools are in src/lib/connector.ts.
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getMe, can } from '@/lib/perm'
import { AUTH_PARAMS, ON_THIS_COMPUTER, checkAuthorize, connectProblem, consentToken } from '@/lib/oauth'
import { personName } from '@/lib/seo'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Connect an app · Whissel Hub' }

type SP = Promise<Record<string, string | string[] | undefined>>

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center px-6 py-10">
      <section className="panel grid w-full max-w-lg gap-4 p-7">
        <img src="/brand/whissel-logo.svg" alt="Whissel Strategies" className="h-8 w-auto justify-self-start" />
        <h1 className="text-5xl">{title}</h1>
        {children}
      </section>
    </main>
  )
}

export default async function Authorize({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams
  const get = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v) || null }
  const check = await checkAuthorize(get)
  if (!check.ok) {
    if ('redirect' in check) redirect(check.redirect)
    return <Box title="Can’t connect"><p className="m-0">{check.page}</p></Box>
  }
  const { req } = check
  const params = new URLSearchParams()
  for (const k of AUTH_PARAMS) { const v = get(k); if (v) params.set(k, v) }
  params.set('redirect_uri', req.redirectUri)
  const me = await getMe()
  if (!me) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${params}`)}`)
  const problem = connectProblem(me)
  if (problem) {
    return (
      <Box title="Can’t connect">
        <p className="m-0">{problem}</p>
        {me.mustChangePassword && <Link href="/account" className="btn justify-self-start">Your account</Link>}
      </Box>
    )
  }
  const app = req.client.app, local = app === ON_THIS_COMPUTER, name = personName(me), saves = can(me, 'connector', 'edit')
  return (
    <Box title={local ? 'Connect this app?' : `Connect ${app}?`}>
      <p className="m-0">{local ? 'The app' : app} will use Whissel Hub as you, <strong>{name}</strong>, with your page access.
        {req.client.name && req.client.name !== app && <span className="text-muted"> It calls itself “{req.client.name}”.</span>}</p>
      <ul className="m-0 grid gap-1 pl-5 text-sm">
        <li>Read clients, monthly plans and deliverables you can open in the hub</li>
        {saves ? (
          <>
            <li>Add deliverables, and save drafts (articles, meta titles and descriptions) while they’re with the writer</li>
            <li>Save live URLs and indexing checks, and add team notes</li>
          </>
        ) : <li>Nothing else: your connector access is View, so it can’t save anything</li>}
      </ul>
      <p className="sm m-0">It can’t pass QA, approve work, send work to QA, publish to websites, add images, or see passwords. What it saves shows in the History as “{name}, using {local ? 'the app' : app}”. You can disconnect it any time on Your account.</p>
      {req.loopback
        ? <p className="note-warn m-0">This sends you back to a program on your own computer ({req.host}). Only allow it if you just started connecting from that program.</p>
        : <p className="sm m-0">After you allow it, you’ll go back to <strong>{req.host}</strong>.</p>}
      <form method="post" action="/oauth/authorize/decide" className="flex flex-wrap gap-2">
        {[...params].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input type="hidden" name="csrf" value={consentToken(me, req)} />
        <button name="decision" value="allow" className="btn btn-primary">Allow</button>
        <button name="decision" value="deny" className="btn">Cancel</button>
      </form>
      <p className="sm m-0">Not you? Sign out on <Link href="/account">Your account</Link>, then start again from {local ? 'the app' : app}.</p>
    </Box>
  )
}
