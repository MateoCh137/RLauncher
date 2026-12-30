import { basename, extname } from 'node:path'
import { UserError } from '../errors.ts'

const SUPPORTED = ['.iso', '.pkg', '.zar', '.zip']
const MAX_NAME_LENGTH = 150
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i

function decode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch (error) {
    if (error instanceof URIError) return text
    throw error
  }
}

export function safeFileName(name: string): string {
  const extension = extname(name)
  const stem = basename(name.replaceAll('\\', '/'), extension)
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, MAX_NAME_LENGTH)
  const readable = stem || 'Juego'
  return `${WINDOWS_RESERVED.test(readable) ? `_${readable}` : readable}${extension.toLowerCase()}`
}

export function parseLink(link: string): { url: string; title: string } {
  const url = URL.parse(link.trim())
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    throw new UserError('Escribe un enlace completo, que empiece por https:// o http://.')
  }
  if (url.username || url.password) {
    throw new UserError('El enlace incluye un usuario y una contraseña. Usa uno que no los lleve.')
  }
  const name = decode(basename(url.pathname))
  return { url: url.href, title: basename(name, extname(name)) || url.hostname }
}

function headerFileName(disposition: string | null): string | null {
  if (!disposition) return null
  const encoded = /filename\*\s*=\s*(?:UTF-8|ISO-8859-1)'[^']*'([^;]+)/i.exec(disposition)?.[1]
  if (encoded) return decode(encoded.trim())
  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition)
  return plain?.[1] ?? plain?.[2]?.trim() ?? null
}

export function responseFileName(response: Response, requested: string): string {
  const fromUrls = [response.url, requested].map((url) => decode(basename(URL.parse(url)?.pathname ?? '')))
  const candidates = [headerFileName(response.headers.get('content-disposition')), ...fromUrls]
  const supported = candidates.find((name) => name && SUPPORTED.includes(extname(name).toLowerCase()))
  if (supported) return safeFileName(supported)
  if (response.headers.get('content-type')?.startsWith('text/html')) {
    throw new UserError('Ese enlace abre una página web, no un archivo. Copia el enlace directo de la descarga.')
  }
  throw new UserError('Ese archivo no es ISO, PKG, ZAR ni ZIP.')
}
