import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Toast } from '@/components/Toast'
import { ViewAsBar } from '@/components/ViewAs'
import './globals.css'

export const metadata: Metadata = { title: 'Whissel Hub', robots: { index: false, follow: false } }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700;9..40,800&display=swap" />
      </head>
      {/* browser extensions such as Grammarly add attributes to <body> before React loads; don't treat that as an error */}
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <ViewAsBar />
        {children}
        <Suspense><Toast /></Suspense>
      </body>
    </html>
  )
}
