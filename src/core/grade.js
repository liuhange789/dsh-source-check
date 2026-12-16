import { claimFor, extractCitations, gradeAgainst, htmlTitle, htmlToText } from './cite.js'

const DEFAULT_TIMEOUT_MS = 8000
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024

/** Fetch one URL as text. Never throws: the failure becomes `ok: false`. */
export async function fetchPage(url, options = {}) {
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
    const page = await fetchPage(citation.url, options)
    graded.push(gradeAgainst(citation, claim, page))
  }
  return { citations, graded, skipped: Math.max(0, citations.length - limit) }
}
