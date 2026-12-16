// Sign-in: username (or email) and password. Logins are made by a super admin (Agency Hub → Users), or by an admin
// giving a client portal access; nobody can sign themselves up. The password check, lockout and throttling are in
// src/lib/login.ts. Sessions are signed cookies (JWT) that carry the person's session version: raising it in the
// database (password reset, "sign out everywhere", deactivating) ends every session they have (checked in src/lib/perm.ts).
import NextAuth, { CredentialsSignin } from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import { attemptLogin, requestIp, type LoginFail } from '@/lib/login'

// the reason a sign-in failed, handed to the login form (src/app/login/actions.ts)
export class LoginError extends CredentialsSignin {
  constructor(why: LoginFail) { super(); this.code = why }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
  pages: { signIn: '/login', error: '/login' },
  providers: [
    Credentials({
      credentials: { username: { label: 'Username or email' }, password: { label: 'Password', type: 'password' } },
      async authorize(credentials, request) {
        const username = typeof credentials?.username === 'string' ? credentials.username : ''
        const password = typeof credentials?.password === 'string' ? credentials.password : ''
        const r = await attemptLogin(username, password, requestIp(request.headers))
        if (!r.ok) throw new LoginError(r.why)
        return { id: r.user.id, name: r.user.name, email: r.user.email, sessionVersion: r.user.sessionVersion }
      },
    }),
  ],
  callbacks: {
    // the session version is copied only at sign-in, never from a session update the browser could send
    jwt({ token, user, trigger }) {
      if (trigger === 'signIn' && user) token.sv = user.sessionVersion ?? 0
      return token
    },
    session({ session, token }) {
      session.user.id = token.sub ?? ''
      session.sv = typeof token.sv === 'number' ? token.sv : -1
      return session
    },
  },
  logger: {
    // a wrong password is normal, not a server error: keep it out of the error log
    error(error) {
      if (error instanceof CredentialsSignin) return
      console.error('[auth]', error.name, error.message, error.cause ?? '')
    },
  },
})
