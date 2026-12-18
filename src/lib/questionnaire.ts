// The client onboarding questionnaire (from the "Web + SEO Questionnaire" Google Doc template). Clients fill it in on
// their portal's onboarding page; the team reads it (and can fill it in during the call) on the client's Questionnaire
// page. Answers are stored by key in client_questionnaires.answers, so a question's wording can change but its key can't.
// Plain module: no server-only imports.

export type QField =
  | { key: string; label: string; kind: 'short' | 'long'; hint?: string }
  | { key: string; label: string; kind: 'access' }

export type QSection = { key: string; title: string; intro?: string; website?: true; groups: { title?: string; intro?: string; fields: QField[] }[] }

const short = (key: string, label: string, hint?: string): QField => ({ key, label, kind: 'short', hint })
const long = (key: string, label: string, hint?: string): QField => ({ key, label, kind: 'long', hint })
const access = (key: string, label: string): QField => ({ key, label, kind: 'access' })

// up to three extra people we'll work with; the second and third show only when asked for
export const CONTACT_SLOTS = 3
const contact = (n: number) => [
  short(`contact${n}.name`, 'Contact name'), short(`contact${n}.role`, 'Title or role'), short(`contact${n}.phone`, 'Phone number(s)'),
  short(`contact${n}.email`, 'Email address'), short(`contact${n}.handles`, 'What will they be handling?'),
  short(`contact${n}.cc`, 'CC them on emails?'), short(`contact${n}.calls`, 'Include them in calls?'),
]

export const QUESTIONNAIRE: QSection[] = [
  {
    key: 'business', title: 'Client and business information',
    groups: [
      { fields: [short('fullName', 'Full name'), short('title', 'Title'), short('businessName', 'Business name'), short('industry', 'Industry'), short('tagline', 'Tagline'),
        short('established', 'Date established'), short('website', 'Website address'), short('phone', 'Phone number(s)'), short('email', 'Email address'),
        short('address', 'Physical address'), short('mailing', 'Mailing address', 'Leave blank if it’s the same.')] },
      ...Array.from({ length: CONTACT_SLOTS }, (_, i) => ({ title: i ? `Another contact (${i + 1})` : 'Another contact', intro: i ? undefined : 'Someone else on your team we’ll be working with.', fields: contact(i + 1) })),
    ],
  },
  {
    key: 'brand', title: 'Business, brand and positioning',
    groups: [
      { title: 'Business overview', fields: [
        long('overview', 'Explain your business. What do you do, and what products or services do you offer?'),
        long('story', 'Why did you start your business? What is your story?'),
        long('mission', 'What is your mission and purpose?'),
        long('valueProp', 'What is your value proposition? Why should someone choose your business?'),
        long('benefits', 'What are the main benefits customers get from your products or services?'),
      ] },
      { title: 'Target audience', fields: [
        long('idealCustomer', 'Who do you serve? Describe your ideal customer: what they’re like, what they value and what they’re trying to achieve.'),
        long('painPoints', 'What are the top three pain points, challenges or frustrations your ideal customer has?'),
        long('solves', 'How do your products or services address these pain points?'),
        long('personas', 'What types of customers do you have now? Which type would you like to attract more of?'),
        long('triggers', 'What usually makes someone need or buy your product or service?'),
        long('objections', 'What might stop someone from choosing your business?'),
        long('overcome', 'How do you overcome that objection?'),
      ] },
      { title: 'Competitive positioning', fields: [
        long('competitors', 'Who are your main competitors? Please give their names and websites where you can.'),
        long('competitorsWell', 'What are your competitors doing well?'),
        long('different', 'How are you different from your competitors? What is unique about your company, services, products or the way you work?'),
        long('knownFor', 'What is the ONE thing you want your company to be known for?'),
      ] },
      { title: 'Brand identity', fields: [
        long('fiveWords', 'List five words that best represent your company.'),
        long('messages', 'What are the three most important messages your brand needs to get across?'),
        long('values', 'What are your top five core values?'),
        long('customerValues', 'Which values matter most to your ideal customers?'),
        long('experience', 'What experience do you want customers to have with your brand? What would you like them to say when recommending you?'),
      ] },
      { title: 'Brand attributes', fields: [
        short('colours', 'Brand colours'), short('coloursAvoid', 'Colours to avoid'),
        short('imageWords', 'Words that describe your brand image'), short('imageWordsNot', 'Words that do NOT describe your brand image'),
        short('emotions', 'Emotions or qualities to connect with the brand'), short('emotionsAvoid', 'Emotions or qualities to avoid'),
        short('guidelines', 'Do you have brand guidelines?', 'If yes, paste a Google Drive or Dropbox link.'),
        long('sensitivities', 'Is there anything sensitive we should know about your brand, industry or audience? Topics, images, words, colours, claims or messages to avoid.'),
        long('requirements', 'Any special requirements we should know about?'),
      ] },
    ],
  },
  {
    key: 'website', title: 'Website strategy', website: true, intro: 'Only if we’re building or redesigning your website.',
    groups: [
      { title: 'Your current website', fields: [
        long('siteLikes', 'What do you like about your current website?'),
        long('siteDislikes', 'What do you dislike about your current website?'),
        long('siteExamples', 'List 3 to 5 websites you like, from any industry, and what you like about them.'),
      ] },
      { title: 'Website goals', fields: [
        long('siteGoal', 'What is the number one goal of your new website?'),
        long('siteCtas', 'What are the two most important calls to action on the home page?'),
        long('siteFeeling', 'In one sentence, how should your ideal website make visitors feel, think or act?'),
        long('sitePages', 'Which pages do you need? Add any notes about the menu or site structure.'),
        long('siteFeatures', 'What features or functions do you need on your website?'),
        long('siteWishlist', 'List five key features you’d love to see on your new website.'),
      ] },
      { title: 'Content and upkeep', fields: [
        short('siteCopy', 'Is the written content for the website ready?'),
        short('siteAssets', 'Do you have professional photos, video, graphics or other brand files?'),
        short('siteCopyHelp', 'Do you need help with copywriting and content marketing?'),
        short('siteUpkeep', 'Do you need help updating and maintaining the website after launch?'),
        short('siteDomain', 'Do you own your domain and have full access to it?'),
        short('siteLaunch', 'When would you like the new website to launch?'),
      ] },
    ],
  },
  {
    key: 'seo', title: 'SEO', intro: 'If you’re not sure about a question, or would rather talk it through, leave it blank or add a note. We’ll go over it on your onboarding call.',
    groups: [
      { fields: [
        long('keywords', 'What are the top phrases or keywords people would use to find your business?'),
        long('areas', 'Do you serve customers across Canada or the US, or mainly locally? Which cities or areas matter most?'),
        long('pastSeo', 'Has anyone done SEO work on the site before, and how long ago? Did they give you any reports we can look at?'),
        long('contentFlow', 'How do blog posts and other content get written and published on your site today?', 'Content is a key part of SEO: more useful pages help Google match you with more searches.'),
        long('approver', 'Who will approve the SEO content we write, and what’s their email address?'),
        long('writers', 'Do you have writers already?'),
        long('mapsOrOrganic', 'For local businesses: we usually work on Google Maps (your Business Profile) and the website’s search results in the same month. Would you like us to focus on one first?'),
        long('topics', 'Which topics would you like us to write about, and which should we stay away from?'),
        long('paidLinks', 'Have you paid for backlinks before?'),
        long('engagement', 'How well does the site keep visitors interested today?'),
        long('conversions', 'How do people usually contact you (form or phone call), and how do you track forms and calls from Google in your sales process?'),
        long('checkPhrases', 'Are there any searches you type in yourself to see how you’re doing on Google?'),
        long('profitable', 'Which services are the most profitable? Do you have any bigger-ticket items?'),
        long('lifetimeValue', 'What is a customer worth over time? Are most customers one-time or returning?'),
        long('salesProcess', 'What does your sales process look like?'),
      ] },
    ],
  },
  {
    key: 'performance', title: 'Business and marketing performance',
    groups: [
      { fields: [
        long('findUs', 'How do people find out about your business today?'),
        long('working', 'What is working well in your business right now?'),
        long('notWorking', 'What isn’t working well?'),
        long('grow', 'Which areas of the business are you most interested in growing?'),
        long('priorities', 'Are there products, services, locations or types of customers you’d like us to focus on?'),
        long('anythingElse', 'Is there anything else we should know about your business, customers, goals or current marketing?'),
      ] },
    ],
  },
  {
    key: 'access', title: 'Website, SEO and marketing access', intro: 'Do you have access to these? We’ll confirm which ones we need. Please don’t type any passwords here.',
    groups: [
      { fields: [
        access('acc.cms', 'Website or CMS'), access('acc.registrar', 'Domain registrar'), access('acc.hosting', 'Website hosting'),
        access('acc.gbp', 'Google Business Profile'), access('acc.ga4', 'Google Analytics (GA4)'), access('acc.gsc', 'Google Search Console'),
        access('acc.gtm', 'Google Tag Manager'), access('acc.ads', 'Google Ads'), access('acc.meta', 'Meta Business Manager'),
        access('acc.social', 'Facebook and Instagram'), access('acc.crm', 'CRM'), access('acc.email', 'Email marketing platform'), access('acc.other', 'Other platforms'),
        long('tracking', 'Do you have any tracking, dashboards, CRM automations, forms, call tracking or other connected tools we should know about?'),
      ] },
    ],
  },
  {
    key: 'final', title: 'Final notes',
    groups: [
      { fields: [
        long('beforeStart', 'Is there anything else you’d like our team to know before we begin?'),
        long('discuss', 'Any expectations, concerns, deadlines or priorities you’d like to talk about on the onboarding call?'),
      ] },
    ],
  },
]

export const ACCESS_CHOICES = [['yes', 'Yes'], ['no', 'No'], ['need', 'Need to get it']] as const

export const sectionsFor = (website: boolean) => QUESTIONNAIRE.filter((s) => website || !s.website)
export const fieldsOf = (s: QSection) => s.groups.flatMap((g) => g.fields)
const allFields = QUESTIONNAIRE.flatMap(fieldsOf)
export const fieldByKey = new Map(allFields.map((f) => [f.key, f]))
export const sectionByKey = new Map(QUESTIONNAIRE.map((s) => [s.key, s]))
export const MAX_LEN = { short: 300, long: 5000 } as const

export type Answers = Record<string, string>

// how many questions have an answer (extra contacts count only if they're used)
export function progress(answers: Answers, sections: QSection[]) {
  let total = 0, done = 0
  for (const s of sections) for (const g of s.groups) {
    const extra = g.fields[0]?.key.match(/^contact(\d)\./)
    if (extra && !g.fields.some((f) => answers[f.key])) continue
    for (const f of g.fields) { total++; if (answers[f.key]?.trim()) done++ }
  }
  return { total, done }
}

const accessLabel = (v: string | undefined) => ACCESS_CHOICES.find(([k]) => k === v)?.[1]

// the answers as Markdown, for writing the strategy (with Claude or by hand)
export function questionnaireMarkdown(clientName: string, answers: Answers, website: boolean) {
  const out = [`# Onboarding questionnaire: ${clientName}`, '']
  for (const s of sectionsFor(website)) {
    out.push(`## ${s.title}`, '')
    for (const g of s.groups) {
      const used = g.fields.filter((f) => answers[f.key]?.trim())
      if (!used.length) continue
      if (g.title) out.push(`### ${g.title}`, '')
      for (const f of used) {
        const v = answers[f.key].trim(), name = /[?:]$/.test(f.label) ? f.label : `${f.label}:`
        out.push(f.kind === 'access' ? `- **${name}** ${accessLabel(v) ?? v}` : f.kind === 'short' ? `- **${name}** ${v}` : `**${f.label}**\n\n${v}\n`)
      }
      out.push('')
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// passwords never belong in the questionnaire (same rule as onboarding answers)
export const looksLikePassword = (v: string) => /\b(password|passwd|pwd|passcode)\s*[:=]/i.test(v)
