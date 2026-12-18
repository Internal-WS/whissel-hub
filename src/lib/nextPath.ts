// Where to go after signing in. Only back to the connector's Allow page (src/app/oauth/authorize); anything else goes to the
// hub's start, so a link can't send someone off to another site after they sign in. Plain module: the sign-in form uses it.
export const safeNext = (v: unknown): string | null =>
  typeof v === 'string' && v.length < 4000 && /^\/oauth\/authorize\?[^\s\\]*$/.test(v) ? v : null
