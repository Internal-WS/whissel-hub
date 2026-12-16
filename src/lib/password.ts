// Password hashing with scrypt (Node's built-in crypto, no extra packages). Stored as
// $scrypt$ln=15,r=8,p=3$<salt>$<hash> (base64url), so the cost can be raised later: old hashes still check, and
// they're re-hashed with the new cost the next time that person signs in (src/lib/login.ts).
// Plain Node only (no Next.js), because the command-line scripts (scripts/users.ts) use it too.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { MAX_PASSWORD } from './loginRules'

// OWASP's scrypt setting: 2^15 × 8 × 128 bytes = 32 MiB of memory per hash, 3 passes
const LN = 15, R = 8, P = 3, KEY = 32, SALT = 16

function derive(password: string, salt: Buffer, ln: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keylen, { N: 2 ** ln, r, p, maxmem: 256 * 2 ** ln * r }, (err, key) => (err ? reject(err) : resolve(key)))
  })
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length > MAX_PASSWORD * 4) throw new Error('password too long')
  const salt = randomBytes(SALT)
  const key = await derive(password, salt, LN, R, P, KEY)
  return `$scrypt$ln=${LN},r=${R},p=${P}$${salt.toString('base64url')}$${key.toString('base64url')}`
}

type Parsed = { ln: number; r: number; p: number; salt: Buffer; key: Buffer }
function parse(stored: string): Parsed | null {
  const m = /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([\w-]{16,64})\$([\w-]{32,128})$/.exec(stored)
  if (!m) return null
  const [ln, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (ln < 10 || ln > 20 || r < 1 || r > 32 || p < 1 || p > 16) return null // refuse settings that would be weak or eat the server
  return { ln, r, p, salt: Buffer.from(m[4], 'base64url'), key: Buffer.from(m[5], 'base64url') }
}

// true when `password` matches the stored hash. Never throws for a bad or missing hash (it just says no).
export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const h = stored ? parse(stored) : null
  if (!h || !password || password.length > MAX_PASSWORD * 4) {
    await dummyCheck(password || 'x')
    return false
  }
  const key = await derive(password, h.salt, h.ln, h.r, h.p, h.key.length)
  return timingSafeEqual(key, h.key)
}

// the stored hash uses an older, cheaper setting than today's
export function needsRehash(stored: string): boolean {
  const h = parse(stored)
  return !h || h.ln < LN || h.r !== R || h.p < P || h.key.length !== KEY
}

// takes as long as a real check, so a wrong username answers no faster than a wrong password
let dummy: Promise<string> | null = null
export async function dummyCheck(password: string) {
  dummy ??= hashPassword(randomBytes(16).toString('hex'))
  const h = parse(await dummy)!
  await derive(password.slice(0, MAX_PASSWORD * 4), h.salt, h.ln, h.r, h.p, h.key.length)
}
