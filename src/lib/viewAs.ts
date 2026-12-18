// "View as": a super admin sees the hub as another login sees it, to check their page access or a client's portal.
// It's view-only: while it's on, every change is refused (getMe in src/lib/perm.ts), so nothing is ever saved under
// someone else's name. The cookie names the person and the super admin who switched, is signed with AUTH_SECRET and
// lasts 2 hours; it only counts while that super admin is still the one signed in.
import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'

export const VIEW_AS_COOKIE = 'hub_view_as'
const HOURS = 2
const secret = () => { const s = process.env.AUTH_SECRET; if (!s) throw new Error('AUTH_SECRET is not set'); return s }
const mac = (body: string) => createHmac('sha256', secret()).update(`view-as\n${body}`).digest('base64url')

export async function setViewAs(targetId: string, adminId: string) {
  const body = [targetId, adminId, (Date.now() + HOURS * 3600_000).toString(36)].join('.')
  ;(await cookies()).set(VIEW_AS_COOKIE, `${body}.${mac(body)}`, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: HOURS * 3600,
  })
}

export async function clearViewAs() { (await cookies()).delete(VIEW_AS_COOKIE) }

// the person being viewed, if the cookie is genuine, unexpired and was set by this super admin
export async function viewAsTarget(adminId: string): Promise<string | null> {
  const raw = (await cookies()).get(VIEW_AS_COOKIE)?.value
  if (!raw) return null
  const parts = raw.split('.')
  if (parts.length !== 4) return null
  const [target, admin, exp, sig] = parts, want = Buffer.from(mac(`${target}.${admin}.${exp}`)), got = Buffer.from(sig)
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  if (admin !== adminId || parseInt(exp, 36) < Date.now()) return null
  return target
}
