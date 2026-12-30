// Gets the Google refresh token for the nightly pull (Search Console, GA4, Business Profile, Google Ads, Sheets, Docs), once.
// Run on your own computer (it opens a sign-in page in your browser):
//   GOOGLE_OAUTH_CLIENT_ID=... GOOGLE_OAUTH_CLIENT_SECRET=... pnpm google:token
// Add --save (pnpm google:token --save) to write the token into .env yourself instead of copying it.
// Sign in with the agency Google account that can see the clients' Search Console, GA4 and the Google Ads manager account.
// Put the printed line in .env on the server. Don't commit it or paste it into chat.
import 'dotenv/config'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const id = process.env.GOOGLE_OAUTH_CLIENT_ID, secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET
if (!id || !secret) {
  console.error('Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET first (the OAuth client of type "Desktop app").')
  process.exit(1)
}
const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly', 'https://www.googleapis.com/auth/adwords',
  'https://www.googleapis.com/auth/spreadsheets.readonly', 'https://www.googleapis.com/auth/documents.readonly', 'https://www.googleapis.com/auth/business.manage',
  'https://www.googleapis.com/auth/drive.readonly'] // Drive: Import from Google Drive on the Images tab
const port = 8765, redirect = `http://127.0.0.1:${port}`, state = randomBytes(16).toString('hex')
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
  client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', state,
})}`

const server = createServer(async (req, res) => {
  const q = new URL(req.url || '/', redirect).searchParams
  if (!q.get('code') && !q.get('error')) { res.end(); return }
  if (q.get('state') !== state || !q.get('code')) {
    res.end('Sign-in failed. Check the terminal.')
    console.error('Sign-in failed:', q.get('error') || 'the reply did not match this request')
    server.close(); return
  }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: q.get('code')!, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' }),
  })
  const t = await r.json() as { refresh_token?: string; scope?: string; error_description?: string }
  res.end(t.refresh_token ? 'Done. You can close this tab and go back to the terminal.' : 'No refresh token came back. Check the terminal.')
  const missing = SCOPES.filter((s) => !t.scope?.split(' ').includes(s))
  if (t.refresh_token) {
    const line = `GOOGLE_REFRESH_TOKEN=${t.refresh_token}`
    if (process.argv.includes('--save')) {
      // writes the token straight into this folder's .env, replacing any old line, so it never has to be copied by hand
      const old = existsSync('.env') ? readFileSync('.env', 'utf8') : ''
      const next = /^GOOGLE_REFRESH_TOKEN=.*$/m.test(old) ? old.replace(/^GOOGLE_REFRESH_TOKEN=.*$/m, line) : `${old.replace(/\n?$/, '\n')}${line}\n`
      writeFileSync('.env', next)
      console.log('\nSaved the new GOOGLE_REFRESH_TOKEN in .env.')
    } else console.log(`\n${line}\n\nPut this line in .env on the server.`)
    if (missing.length) console.log(`\nWarning: these permissions weren't ticked, so their data won't pull: ${missing.join(', ')}. Run this again and tick every box.`)
  } else console.error('No refresh token:', t.error_description || r.status)
  server.close()
})
server.listen(port, '127.0.0.1', () => console.log(`Open this address in your browser and sign in:\n\n${url}\n`))
