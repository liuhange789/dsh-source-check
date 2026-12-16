/**
 * Citation extraction and claim anchoring. Everything here is deterministic:
 * the same answer always yields the same citations and the same claim text.
 */

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'was', 'were', 'are', 'will', 'would', 'there',
  'their', 'them', 'than', 'then', 'when', 'what', 'which', 'while', 'about', 'after', 'before', 'into', 'over',
  'also', 'more', 'most', 'such', 'some', 'only', 'other', 'each', 'been', 'being', 'because', 'between', 'both',
  'can', 'could', 'does', 'did', '但是', '因为', '所以', '如果', '以及', '并且', '而且', '可以', '我们', '他们', '这个', '那个', '其中',
])

const NUMBER_RE = /(-?\d[\d,]*(?:\.\d+)?)\s*(%|percent|percentage|亿元|万元|亿|万|元|美元|倍|人|台|个|次|tokens?|ms|s\b|KB|MB|GB|TB)/gi

/** Markdown links, bare URLs and reference-style links, in document order. */
export function extractCitations(text) {
  const source = String(text ?? '')
  const found = []
  const linkRe = /\[([^\]]*)\]\((<?)([^)\s>]+)(>?)\)/g
  let match = linkRe.exec(source)
  while (match) {
    found.push({ index: match.index, length: match[0].length, label: match[1] || match[3], url: match[3].trim(), style: 'markdown' })
    match = linkRe.exec(source)
  }
  const bareRe = /(?<!\]\()https?:\/\/[^\s<>()"']+/g
  let bare = bareRe.exec(source)
  while (bare) {
    const already = found.some((item) => item.index <= bare.index && bare.index < item.index + item.length)
    if (!already) found.push({ index: bare.index, length: bare[0].length, label: bare[0], url: bare[0], style: 'bare' })
    bare = bareRe.exec(source)
  }
  found.sort((a, b) => a.index - b.index)
  const seen = new Set()
  return found.filter((item) => {
    if (seen.has(item.url)) return false
    seen.add(item.url)
    return true
  })
}

/** The sentence that carries the citation, with the link removed. */
export function claimFor(text, citation) {
  const source = String(text ?? '')
  const bounds = /[.!?\u3002\uff01\uff1f]\s|\n\n/g
  let start = 0
  let end = source.length
  bounds.lastIndex = 0
  let match = bounds.exec(source)
  while (match) {
    const boundary = match.index + 1
    if (boundary <= citation.index) start = boundary
    else {
      end = boundary
      break
    }
    match = bounds.exec(source)
  }
  const sentence = source.slice(start, end).replace(/\[[^\]]*\]\([^)]*\)/g, ' ').replace(/https?:\/\/\S+/g, ' ')
  return sentence.replace(/\s+/g, ' ').trim()
}

/** Salient terms from a claim: ASCII words >= 4 chars and CJK bigrams. */
export function claimTerms(claim) {
  const text = String(claim ?? '').toLowerCase()
  const terms = new Set()
  for (const word of text.match(/[a-z][a-z0-9-]{3,}/g) ?? []) {
    if (!STOPWORDS.has(word)) terms.add(word)
  }
  for (const run of text.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    for (let i = 0; i + 1 < run.length; i += 1) terms.add(run.slice(i, i + 2))
  }
  return [...terms]
}

/** Numbers in the claim, with their unit, so the source can be compared. */
export function claimNumbers(claim) {
  const out = []
  const re = new RegExp(NUMBER_RE.source, 'gi')
  let match = re.exec(String(claim ?? ''))
  while (match) {
    const value = match[1].replace(/,/g, '')
    out.push({ raw: match[0].trim(), value: Number(value), unit: (match[2] ?? '').toLowerCase() })
    match = re.exec(String(claim ?? ''))
  }
  return out
}

/** Strip markup from HTML so terms and numbers can be matched on text. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

/** <title> from HTML, for the report row. */
export function htmlTitle(html) {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html ?? ''))
  return match ? htmlToText(match[1]).slice(0, 120) : null
}

/**
 * Grade one citation against its fetched page.
 * Grades: supported | partial | unsupported | dead | unreachable.
 */
export function gradeAgainst(citation, claim, page) {
  const terms = claimTerms(claim)
  const numbers = claimNumbers(claim)
  if (!page.ok) {
    return {
      ...citation,
      claim,
      grade: page.status && page.status >= 400 && page.status < 500 ? 'dead' : 'unreachable',
      httpStatus: page.status ?? null,
      reason: page.error ?? `HTTP ${page.status}`,
      matched: 0,
      total: terms.length,
      numbers,
      title: null,
    }
  }
  const haystack = String(page.text ?? '').toLowerCase()
  const matched = terms.filter((term) => haystack.includes(term))
  const ratio = terms.length ? matched.length / terms.length : 0
  const missingNumbers = numbers.filter((number) => !haystack.includes(String(number.value)))
  const grade = matched.length === 0 && numbers.length === 0 ? 'unsupported' : ratio >= 0.6 ? 'supported' : ratio >= 0.25 ? 'partial' : 'unsupported'
  return {
    ...citation,
    claim,
    grade,
    httpStatus: page.status ?? null,
    title: page.title ?? null,
    matched: matched.length,
    total: terms.length,
    ratio: Math.round(ratio * 100),
    matchedTerms: matched.slice(0, 8),
    missingNumbers,
    numbers,
  }
}

/** Counts per grade, for the headline. */
export function gradeCounts(graded) {
  const counts = { supported: 0, partial: 0, unsupported: 0, dead: 0, unreachable: 0, total: graded.length }
  for (const item of graded) counts[item.grade] = (counts[item.grade] ?? 0) + 1
  return counts
}
