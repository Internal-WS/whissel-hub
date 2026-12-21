// the client's logo; without one, an empty black box with an outline
export function ClientLogo({ client, size = 36 }: { client: { name: string; logoUrl: string | null; website?: string | null }; size?: number }) {
  const style = { width: size, height: size }
  if (client.logoUrl) return <img src={client.logoUrl} alt="" style={style} className="flex-none rounded-lg bg-white object-contain p-0.5" loading="lazy" />
  return <span style={style} className="block flex-none rounded-lg border border-line bg-black" aria-hidden />
}
