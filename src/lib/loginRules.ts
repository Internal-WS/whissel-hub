// What a username, email and password must be, and a random password to suggest. No imports, so the browser
// (the "Make one" button), the server and the command-line scripts all use the same rules.

export const cleanUsername = (v: unknown) => String(v ?? '').trim().toLowerCase()
export const cleanEmail = (v: unknown) => String(v ?? '').trim().toLowerCase()
export function usernameProblem(u: string) {
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(u)) return 'Usernames are 3 to 40 characters: letters, numbers, dots, dashes or underscores, starting with a letter or number.'
  return null
}
export const emailProblem = (e: string) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 254 ? null : 'That doesn’t look like an email address.')

export const MIN_PASSWORD = 10
export const MAX_PASSWORD = 200

// a few passwords people pick most; anything in here (or built on it) is refused
const COMMON = ['password', 'passw0rd', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'letmein', 'welcome', 'iloveyou', 'admin', 'administrator',
  'changeme', 'whissel', 'whisselstrategies', 'strategies', 'monkey', 'dragon', 'football', 'baseball', 'hockey', 'sunshine', 'princess',
  'abc123', '123456', '1234567', '12345678', '123456789', '1234567890', '111111', '000000', '987654321']

// null when the password is fine, otherwise a short reason the person can read
export function passwordProblem(password: string, who: { username?: string | null; email?: string | null; name?: string | null } = {}): string | null {
  const p = password.normalize('NFKC')
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`
  if (p.length > MAX_PASSWORD) return `Use ${MAX_PASSWORD} characters or fewer.`
  if (p.trim() !== p) return 'Don’t start or end the password with a space.'
  const low = p.toLowerCase()
  if (new Set(low).size < 4) return 'Use more different characters.'
  const bare = low.replace(/[^a-z0-9]/g, '')
  if (COMMON.some((c) => bare === c || (c.length >= 6 && bare.includes(c)))) return 'That password is too common. Pick something harder to guess.'
  const mine = [who.username, who.email?.split('@')[0], ...(who.name ?? '').split(/\s+/)].map((v) => (v ?? '').toLowerCase()).filter((v) => v.length >= 4)
  if (mine.some((v) => low.includes(v))) return 'Don’t use your name, username or email in the password.'
  return null
}

// 16 random characters in 4 groups (about 79 bits), without look-alikes (0/o, 1/l/i). `bytes` must be random.
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz' // 31 characters
export function makePassword(randomBytes: (n: number) => Uint8Array): string {
  let out = ''
  while (out.length < 16) {
    for (const b of randomBytes(32)) {
      if (b >= 248 || out.length >= 16) continue // 248 = 8 × 31, so every character is equally likely
      out += ALPHABET[b % 31]
    }
  }
  return out.match(/.{4}/g)!.join('-')
}
