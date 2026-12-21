// the address clients add as a user on their accounts (shown in the access steps and on the portal's Access page)
export const ACCESS_EMAIL = 'jaden@whisselstrategies.com'

// The standard onboarding checklist. Onboarding is for SEO clients only (marketing has none for now).
export const ONBOARD_TEMPLATE: { section: string; title: string; owner: 'team' | 'client'; kind?: 'questionnaire'; details: string }[] = [
  { section: 'Getting started', title: 'Contract signed', owner: 'team', details: '' },
  { section: 'Getting started', title: 'Kickoff call', owner: 'team', details: 'Goals, top services, areas to win, who approves work.' },
  { section: 'Getting started', title: 'Send the portal login', owner: 'team', details: 'Account page → Portal access.' },
  { section: 'Questionnaire', title: 'Onboarding questionnaire', owner: 'client', kind: 'questionnaire', details: 'Tell us about your business, your customers and your goals. It shapes your strategy. Leave anything you’re not sure about blank; we’ll go over it on your onboarding call.' },
  { section: 'Access', title: 'Google Search Console access', owner: 'client', details: `In Search Console: Settings → Users and permissions → Add user: ${ACCESS_EMAIL}, with Restricted permission.` },
  { section: 'Access', title: 'Google Analytics access', owner: 'client', details: `In Google Analytics: Admin → Property access management → + → Add users: ${ACCESS_EMAIL}, with the Viewer role.` },
  { section: 'Access', title: 'Google Business Profile access', owner: 'client', details: `In your Business Profile: ⋮ → Business Profile settings → Managers → Add: ${ACCESS_EMAIL}.` },
  { section: 'Access', title: 'Website access', owner: 'client', details: `Add a user for us on your website (WordPress, Shopify, Wix…) with ${ACCESS_EMAIL}. Please don’t type passwords here.` },
  { section: 'Our setup', title: 'Link Search Console and GA4', owner: 'team', details: 'Account page → Connections.' },
  { section: 'Our setup', title: 'Set up the Google Drive photo folder', owner: 'team', details: '' },
  { section: 'Our setup', title: 'Keyword and competitor research', owner: 'team', details: '' },
  { section: 'Our setup', title: 'Write the SEO strategy', owner: 'team', details: 'SEO Hub → Strategy.' },
  { section: 'Our setup', title: 'Plan the first month of deliverables', owner: 'team', details: '' },
]
