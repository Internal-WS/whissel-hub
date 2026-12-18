// the same document at the address made from the connector's own path (/mcp), which apps try first
import { json, preflight, resourceMetadata } from '@/lib/oauthHttp'

export const dynamic = 'force-dynamic'
export const GET = () => json(resourceMetadata())
export const OPTIONS = preflight
