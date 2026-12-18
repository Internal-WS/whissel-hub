// how apps sign in to the hub (RFC 8414): the addresses in src/app/oauth
import { json, preflight, serverMetadata } from '@/lib/oauthHttp'

export const dynamic = 'force-dynamic'
export const GET = () => json(serverMetadata())
export const OPTIONS = preflight
