// Client logos uploaded in the Agency Hub (Settings): checked by their bytes, shrunk to 256px WebP (transparency kept),
// stored under logos/<clientId>/ with a row in `files`, and served by src/app/media/logo/[client]/[file]/route.ts to
// the team and that client's own logins only. clients.logo_url then holds the hub's own address for it.
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { isItemId } from './media'
import { ImageError, sniff } from './library'
import { putFile, type Db } from './files'

export const MAX_LOGO = 5 * 1024 * 1024
const SIZE = 256
export const isLogoFile = (v: string) => /^[0-9a-f]{16}\.webp$/.test(v)
export const logoKey = (clientId: string, file: string) => `logos/${clientId}/${file}`
export const isUploadedLogo = (url: string | null | undefined) => !!url && url.startsWith('/media/logo/')

// returns the address to save in clients.logo_url; throws ImageError with a short reason the person can read
export async function saveLogo(db: Db, clientId: string, input: Buffer, meta: { uploadedBy?: string | null; originalName?: string | null } = {}) {
  if (!isItemId(clientId)) throw new ImageError('bad client')
  if (!input.length) throw new ImageError('choose an image first')
  if (input.length > MAX_LOGO) throw new ImageError('the logo is over 5 MB')
  if (!sniff(input)) throw new ImageError('the logo must be a PNG, JPEG, WebP, GIF or AVIF image (not SVG)')
  let out: Buffer
  try {
    out = await sharp(input, { animated: false, limitInputPixels: 50_000_000 }).rotate()
      .resize({ width: SIZE, height: SIZE, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90, alphaQuality: 100 }).toBuffer()
  } catch { throw new ImageError('the image is damaged or can’t be read') }
  const file = `${createHash('sha256').update(out).digest('hex').slice(0, 16)}.webp`
  await putFile(db, { key: logoKey(clientId, file), body: out, contentType: 'image/webp', purpose: 'logo', clientId, uploadedBy: meta.uploadedBy ?? null, originalName: meta.originalName ?? null })
  return `/media/logo/${clientId}/${file}`
}
