'use client'
// Shown when the page itself fails to draw (even the layout). Reports the error to Sentry when it's set up.
import * as Sentry from '@sentry/nextjs'
import { useEffect } from 'react'

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error) }, [error])
  return (
    <html lang="en-CA">
      <body style={{ fontFamily: '"DM Sans", system-ui, sans-serif', background: '#111111', color: '#ffffff', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: 'center' }}>
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>Something went wrong</h1>
          <p style={{ color: '#9a9a9a', margin: '0 0 20px' }}>This page couldn’t load. Try again, or go back to the start.</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <button type="button" onClick={reset} style={{ padding: '8px 14px', borderRadius: 8, border: 0, background: '#f26b21', color: '#fff', cursor: 'pointer' }}>Try again</button>
            {/* a plain link on purpose: the app's router may be what failed */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #3a3a3a', color: '#ffffff', textDecoration: 'none' }}>Start page</a>
          </div>
          {error.digest && <p style={{ color: '#9a9a9a', fontSize: 12, marginTop: 20 }}>Reference: {error.digest}</p>}
        </main>
      </body>
    </html>
  )
}
