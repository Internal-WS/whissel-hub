import { redirect } from 'next/navigation'

// the Dashboard is now the SEO hub's main page (src/app/seo/page.tsx); old links land there
export default function OldDashboard() {
  redirect('/seo')
}
