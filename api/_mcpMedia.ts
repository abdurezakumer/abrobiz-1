/* Bounded, SSRF-resistant media ingestion for owner-authorized MCP tools. */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import https from 'node:https'

export const MCP_MEDIA_MAX_BYTES = 3 * 1024 * 1024
export type McpMediaKind = 'image' | 'video'
export type DetectedMcpMedia = {
  kind: McpMediaKind
  contentType: 'image/jpeg' | 'image/png' | 'image/webp' | 'video/mp4' | 'video/webm'
  extension: 'jpg' | 'png' | 'webp' | 'mp4' | 'webm'
}

export function detectMcpMedia(bytes: Uint8Array, expectedKind: McpMediaKind): DetectedMcpMedia | null {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  if (expectedKind === 'image') {
    if (bytes.length >= 4 && starts(0xff, 0xd8, 0xff) && hasMarkerNearEnd(bytes, 0xff, 0xd9)) return { kind: 'image', contentType: 'image/jpeg', extension: 'jpg' }
    if (bytes.length >= 20 && starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) && hasTextNearEnd(bytes, 'IEND')) return { kind: 'image', contentType: 'image/png', extension: 'png' }
    const riffSize = bytes.length >= 8 ? bytes[4] + bytes[5] * 0x100 + bytes[6] * 0x10000 + bytes[7] * 0x1000000 : -1
    if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP' && riffSize >= 4 && riffSize + 8 <= bytes.length) return { kind: 'image', contentType: 'image/webp', extension: 'webp' }
  } else {
    if (bytes.length >= 12 && ascii(bytes, 4, 8) === 'ftyp') return { kind: 'video', contentType: 'video/mp4', extension: 'mp4' }
    if (bytes.length >= 4 && starts(0x1a, 0x45, 0xdf, 0xa3)) return { kind: 'video', contentType: 'video/webm', extension: 'webm' }
  }
  return null
}

export function decodeMcpMediaBase64(value: string, kind: McpMediaKind): { bytes: Uint8Array; media: DetectedMcpMedia } {
  if (value.length > Math.ceil(MCP_MEDIA_MAX_BYTES * 4 / 3) + 8 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Media must be valid base64 and no larger than 3 MiB.')
  const bytes = Buffer.from(value, 'base64')
  if (!bytes.byteLength || bytes.byteLength > MCP_MEDIA_MAX_BYTES) throw new Error('Media must be no larger than 3 MiB.')
  const media = detectMcpMedia(bytes, kind)
  if (!media) throw new Error('The media content is unsupported or does not match the selected media type.')
  return { bytes, media }
}

export function isPublicMcpMediaAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number)
    if (![a, b, c].every(Number.isFinite)) return false
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 0)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100))
      || (a === 203 && b === 0 && c === 113))
  }
  if (family === 6) {
    const normalized = address.toLowerCase().split('%')[0]
    // Permit only global-unicast 2000::/3, excluding documentation and
    // transition/benchmark ranges that should not host public media.
    if (!/^[23][0-9a-f]{0,3}:/.test(normalized)) return false
    if (/^(2001:db8:|2001:0:|2001:10:|2001:2:|2001:20:|2002:|3fff:)/.test(normalized)) return false
    return true
  }
  return false
}

export function validateMcpMediaSource(value: string, allowedHosts: string[]): URL {
  let url: URL
  try { url = new URL(value) } catch { throw new Error('Media source URL is invalid.') }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.hash || isIP(url.hostname)) throw new Error('Media source must be a public HTTPS URL.')
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!allowedHosts.map(host => host.trim().toLowerCase().replace(/\.$/, '')).includes(hostname)) throw new Error('This media host is not approved for AbroBiz MCP imports.')
  return url
}

export async function fetchApprovedMcpMedia(url: URL, kind: McpMediaKind): Promise<{ bytes: Uint8Array; media: DetectedMcpMedia }> {
  const resolved = await lookup(url.hostname, { all: true, verbatim: true })
  if (!resolved.length || resolved.some(entry => !isPublicMcpMediaAddress(entry.address))) throw new Error('Media source host did not resolve to a public address.')
  const pinned = resolved[0]
  const responseBytes = await new Promise<Uint8Array>((resolve, reject) => {
    const request = https.request({
      hostname: url.hostname,
      port: 443,
      method: 'GET',
      path: `${url.pathname}${url.search}`,
      servername: url.hostname,
      headers: { Accept: kind === 'image' ? 'image/jpeg,image/png,image/webp' : 'video/mp4,video/webm', Host: url.host },
      lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family),
    }, response => {
      const status = response.statusCode ?? 0
      const length = Number(response.headers['content-length'] ?? 0)
      if (status !== 200 || (length > 0 && length > MCP_MEDIA_MAX_BYTES)) {
        response.destroy()
        reject(new Error(status >= 300 && status < 400 ? 'Media source redirects are not allowed.' : 'Media source is unavailable or too large.'))
        return
      }
      const chunks: Buffer[] = []
      let total = 0
      response.on('data', (chunk: Buffer) => {
        total += chunk.byteLength
        if (total > MCP_MEDIA_MAX_BYTES) { response.destroy(new Error('Media source is larger than 3 MiB.')); return }
        chunks.push(chunk)
      })
      response.on('error', reject)
      response.on('end', () => resolve(Buffer.concat(chunks)))
    })
    request.setTimeout(10_000, () => request.destroy(new Error('Media source request timed out.')))
    request.on('error', reject)
    request.end()
  })
  const media = detectMcpMedia(responseBytes, kind)
  if (!media) throw new Error('The media content is unsupported or does not match the selected media type.')
  return { bytes: responseBytes, media }
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.slice(start, end))
}

function hasMarkerNearEnd(bytes: Uint8Array, first: number, second: number): boolean {
  const start = Math.max(0, bytes.length - 64 * 1024)
  for (let index = bytes.length - 2; index >= start; index -= 1) if (bytes[index] === first && bytes[index + 1] === second) return true
  return false
}

function hasTextNearEnd(bytes: Uint8Array, value: string): boolean {
  const start = Math.max(0, bytes.length - 64 * 1024)
  for (let index = bytes.length - value.length; index >= start; index -= 1) if (ascii(bytes, index, index + value.length) === value) return true
  return false
}
