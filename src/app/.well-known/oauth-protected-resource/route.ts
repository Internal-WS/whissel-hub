// what the hub's connector is and where to sign in for it (RFC 9728). Claude and Grok read this when they connect.
import { json, preflight, resourceMetadata } from '@/lib/oauthHttp'

export const dynamic = 'force-dynamic'
export const GET = () => json(resourceMetadata())
export const OPTIONS = preflight
