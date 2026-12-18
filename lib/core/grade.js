import { claimFor, extractCitations, gradeAgainst, htmlTitle, htmlToText } from './cite.js'

const DEFAULT_TIMEOUT_MS = 8000
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024

const BLOCKED_HOST_SUFFIX = ['.localhost', '.local', '.internal', '.lan', '.home.arpa']

function ipv4Blocked(host) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return false
  const octets = match.slice(1).map(Number)
  if (octets.some((octet) => octet > 255)) return true
  const [a, b] = octets
  if (a === 127 || a === 10 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  return false
}

function ipv6Blocked(host) {
  const text = host.replace(/^\[|\]$/g, '').toLowerCase()
  if (text === '::1' || text === '::') return true
  if (/^fc|^fd|^fe80|^ff/.test(text)) return true
  return false
}

/**
 * Reject loopback, private, link-local and CGNAT targets before any request
 * leaves the plugin, and after redirects follow to the final URL.
 */
export function isBlockedTarget(url) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return true
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return true
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost') return true
  if (BLOCKED_HOST_SUFFIX.some((suffix) => host.endsWith(suffix))) return true
  if (/^[0-9.]+$/.test(host) && ipv4Blocked(host)) return true
  if (host.includes(':') && ipv6Blocked(host)) return true
  return false
}

/** Fetch one URL as text. Never throws: the failure becomes `ok: false`. */
export async function fetchPage(url, options = {}) {
  if (isBlockedTarget(url)) {
    return { ok: false, status: null, error: 'blocked target: localhost or private network address' }
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (typeof fetchImpl !== 'function') return { ok: false, status: null, error: 'no fetch available in this runtime' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'dsh-source-check/0.1 (+https://github.com/liuhange789/dsh-source-check)', accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5' },
    })
    const contentType = response.headers?.get?.('content-type') ?? ''
    if (response.url && isBlockedTarget(response.url)) {
      return { ok: false, status: null, error: 'blocked target after redirect: localhost or private network address' }
    }
    if (!response.ok) return { ok: false, status: response.status, error: `HTTP ${response.status}`, contentType }
    if (contentType && !/text|json|xml|xhtml/i.test(contentType)) {
      return { ok: false, status: response.status, error: `not a text document (${contentType})`, contentType }
    }
    const buffer = Buffer.from(await response.arrayBuffer())
    const text = buffer.subarray(0, options.maxBytes ?? DEFAULT_MAX_BYTES).toString('utf8')
    return {
      ok: true,
      status: response.status,
      contentType,
      url: response.url || url,
      title: htmlTitle(text),
      text: htmlToText(text),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, status: null, error: /abort/i.test(message) ? `timeout after ${timeout} ms` : message }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Grade every citation in an answer. Citations are checked one at a time so a
 * slow host cannot block the whole report; each failure is reported per link.
 */
export async function checkText(text, options = {}) {
  const citations = extractCitations(text)
  const limit = options.limit ?? 25
  const graded = []
  for (const citation of citations.slice(0, limit)) {
    const claim = claimFor(text, citation)
    if (options.offline) {
      graded.push({ ...citation, claim, grade: 'unreachable', httpStatus: null, reason: 'offline mode: link not opened', matched: 0, total: 0, numbers: [] })
      continue
    }
    if (isBlockedTarget(citation.url)) {
      graded.push({ ...citation, claim, grade: 'unreachable', httpStatus: null, reason: 'blocked target: localhost or private network address', matched: 0, total: 0, numbers: [] })
      continue
    }
    const page = await fetchPage(citation.url, options)
    graded.push(gradeAgainst(citation, claim, page))
  }
  return { citations, graded, skipped: Math.max(0, citations.length - limit) }
}
