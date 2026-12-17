// Logins from the server's command line: for the first super admin after a deploy, or if nobody can sign in.
// Everything else is done in the hub (Agency Hub → Users).
//   pnpm users list
//   pnpm users create --username=jaden --email=jaden@example.com [--name="Jaden"] [--role=super_admin|team|client] [--must-change]
//   pnpm users password <username or email> [--must-change] [--generate]
//   pnpm users unlock <username or email>
//   pnpm users role <username or email> <super_admin|team|client>
// A team login made here starts with View only page access; change it in Agency Hub → Users → Page access.
// Passwords are typed at a hidden prompt (or piped in on one line). --generate makes a random one and shows it once.
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { eq, or, sql } from 'drizzle-orm'
import { users, auditLog, clientMembers } from '../src/db/schema'
import { db, pg } from '../src/jobs/common'
import { hashPassword } from '../src/lib/password'
import { cleanEmail, cleanUsername, emailProblem, makePassword, passwordProblem, usernameProblem } from '../src/lib/loginRules'
import { presetAccess } from '../src/lib/access'

const ROLES = ['super_admin', 'team', 'client'] as const
type Role = (typeof ROLES)[number]
const args = process.argv.slice(2)
const flag = (k: string) => args.includes(`--${k}`)
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3)
const plain = args.filter((a) => !a.startsWith('--'))

// one line from the person at the keyboard; hidden = nothing echoed (for passwords)
function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY })
    if (hidden && process.stdin.isTTY) {
      const out = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream }
      out._writeToOutput = (s: string) => { if (s.includes(question)) out.output.write(s) }
    }
    rl.question(question, (answer) => { rl.close(); if (hidden && process.stdin.isTTY) process.stdout.write('\n'); resolve(answer) })
  })
}

async function newPassword(who: { username: string; email: string; name?: string | null }) {
  if (flag('generate')) {
    const p = makePassword((n) => randomBytes(n))
    console.log(`\n  New password for ${who.username}: ${p}\n  (shown once: give it to them in person or by phone)\n`)
    return p
  }
  const p = await ask('New password: ', true)
  const bad = passwordProblem(p, who)
  if (bad) throw new Error(bad)
  if (process.stdin.isTTY && (await ask('Same password again: ', true)) !== p) throw new Error('the two passwords don’t match')
  return p
}

async function find(idOrEmail: string | undefined) {
  const id = (idOrEmail ?? '').trim().toLowerCase()
  if (!id) throw new Error('give a username or email')
  const rows = await db.select().from(users).where(or(eq(sql`lower(${users.username})`, id), eq(sql`lower(${users.email})`, id))).limit(2)
  const u = rows.find((r) => r.username.toLowerCase() === id) ?? (rows.length === 1 ? rows[0] : undefined)
  if (!u) throw new Error(`nobody with the username or email "${id}"`)
  return u
}
const log = (action: string, u: { id: string; username: string }, details: Record<string, unknown> = {}) =>
  db.insert(auditLog).values({ actor: 'server command line', action, targetUserId: u.id, target: u.username, details })

async function main() {
  const cmd = plain[0]
  if (cmd === 'list') {
    const rows = await db.select().from(users).orderBy(users.agencyRole, users.username)
    const now = Date.now()
    for (const u of rows) {
      const state = u.deactivatedAt ? 'turned off' : u.lockedUntil && u.lockedUntil.getTime() > now ? 'locked' : !u.passwordHash ? 'no password' : u.mustChangePassword ? 'must change password' : 'active'
      console.log([u.username.padEnd(24), (u.agencyRole ?? 'client').padEnd(12), u.email.padEnd(36), state].join(' '))
    }
    console.log(`${rows.length} logins`)
  } else if (cmd === 'create') {
    const username = cleanUsername(opt('username')), email = cleanEmail(opt('email')), name = opt('name')?.trim() || null
    const role = (opt('role') ?? 'team') as Role
    const bad = usernameProblem(username) ?? emailProblem(email) ?? (ROLES.includes(role) ? null : `role must be one of ${ROLES.join(', ')}`)
    if (bad) throw new Error(bad)
    const taken = await db.select({ id: users.id }).from(users).where(or(eq(sql`lower(${users.username})`, username), eq(sql`lower(${users.email})`, email))).limit(1)
    if (taken.length) throw new Error('that username or email already has a login (use "password" to set its password)')
    const password = await newPassword({ username, email, name })
    const [u] = await db.insert(users).values({ username, email, name, agencyRole: role === 'client' ? null : role, pageAccess: role === 'team' ? presetAccess('view') : {}, passwordHash: await hashPassword(password),
      mustChangePassword: flag('must-change'), passwordChangedAt: new Date() }).returning()
    await log('user.create', u, { role })
    console.log(`Made ${username} (${role}). They can sign in now.`)
  } else if (cmd === 'password') {
    const u = await find(plain[1])
    const password = await newPassword(u)
    await db.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: flag('must-change'), passwordChangedAt: new Date(),
      sessionVersion: sql`${users.sessionVersion} + 1`, failedLogins: 0, lockedUntil: null, updatedAt: new Date() }).where(eq(users.id, u.id))
    await log('user.password_reset', u, { mustChange: flag('must-change') })
    console.log(`Password set for ${u.username}${u.deactivatedAt ? ' (their login is turned off: turn it back on in the hub)' : ''}. They were signed out everywhere.`)
  } else if (cmd === 'unlock') {
    const u = await find(plain[1])
    await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, u.id))
    await log('user.unlock', u)
    console.log(`Unlocked ${u.username}.`)
  } else if (cmd === 'role') {
    const u = await find(plain[1]), role = plain[2] as Role
    if (!ROLES.includes(role)) throw new Error(`role must be one of ${ROLES.join(', ')}`)
    // joining the team with no page access yet: View only; a client login keeps none
    const access = role === 'client' ? { pageAccess: {} } : role === 'team' && !Object.keys(u.pageAccess ?? {}).length ? { pageAccess: presetAccess('view') } : {}
    await db.update(users).set({ agencyRole: role === 'client' ? null : role, ...access, updatedAt: new Date() }).where(eq(users.id, u.id))
    if (role !== 'client') await db.delete(clientMembers).where(eq(clientMembers.userId, u.id)) // the team sees every client
    await log('user.role', u, { from: u.agencyRole ?? 'client', to: role })
    console.log(`${u.username} is now ${role}.`)
  } else {
    console.log('Use: pnpm users list | create --username= --email= [--name=] [--role=] | password <username> | unlock <username> | role <username> <role>')
    process.exitCode = 1
  }
}

main().catch((e) => { console.error(`Stopped: ${e instanceof Error ? e.message : e}`); process.exitCode = 1 }).finally(() => pg.end())
