import { bullets, code, table, truncate } from '../kit/md.js'
import { gradeCounts } from './cite.js'

const GRADE_LABEL = {
  supported: 'SUPPORTED',
  partial: 'PARTIAL',
  unsupported: 'UNSUPPORTED',
  dead: 'DEAD',
  unreachable: 'UNREACHABLE',
}

function renderOne(item, t) {
  const lines = [`${GRADE_LABEL[item.grade] ?? item.grade} ${item.url}`]
  if (item.title) lines.push(`  ${t('page')}: ${item.title}`)
  if (item.claim) lines.push(`  ${t('claim')}: ${truncate(item.claim, 200)}`)
  if (item.grade === 'supported' || item.grade === 'partial') {
    lines.push(`  ${t('terms')}: ${item.matched}/${item.total}${item.total ? ` (${item.ratio}%)` : ''}`)
    if (item.matchedTerms?.length) lines.push(`  ${t('found')}: ${item.matchedTerms.join(', ')}`)
  }
  if (item.missingNumbers?.length) {
    lines.push(`  ${t('numbers')}: ${item.missingNumbers.map((number) => code(number.raw)).join(', ')} ${t('numbersMissing')}`)
  }
  if (item.reason) lines.push(`  ${t('reason')}: ${item.reason}`)
  if (item.httpStatus) lines.push(`  ${t('status')}: HTTP ${item.httpStatus}`)
  return lines.join('\n')
}

/** Full citation report for one answer. */
export function renderReport(result, t) {
  const counts = gradeCounts(result.graded)
  if (!result.citations.length) {
    return [t('noCitations'), '', t('noCitationsHint')].join('\n')
  }
  const lines = [t('headline', counts), '']
  lines.push(
    table(
      [t('col.grade'), t('col.host'), t('col.claim')],
      result.graded.map((item) => [GRADE_LABEL[item.grade] ?? item.grade, hostOf(item.url), truncate(item.claim || '—', 70)]),
    ),
  )
  lines.push('')
  lines.push(t('detail'))
  for (const item of result.graded) lines.push('', renderOne(item, t))
  if (result.skipped) lines.push('', t('skipped', { count: result.skipped }))
  lines.push('', t('method'))
  return lines.join('\n')
}

export function hostOf(url) {
  try {
    return new URL(url).host
  } catch {
    return String(url).slice(0, 60)
  }
}

/** Several documents at once: which file carries the worst citation. */
export function renderBatch(rows, t) {
  const lines = [t('batchHead', { count: rows.length })]
  if (!rows.length) {
    lines.push('', t('batchEmpty'))
    return lines.join('\n')
  }
  lines.push('')
  lines.push(
    table(
      [t('col.file'), t('col.citations'), t('col.risk')],
      rows.map((row) => {
        const counts = gradeCounts(row.graded)
        const risk = counts.unsupported + counts.dead + counts.unreachable > 0 ? 'blocked' : counts.partial > 0 ? 'advisory' : counts.total ? 'ready' : 'none'
        return [row.file, String(counts.total), t(risk)]
      }),
    ),
  )
  const bad = rows.filter((row) => row.graded.some((item) => ['unsupported', 'dead'].includes(item.grade)))
  if (bad.length) {
    lines.push('', t('batchBad', { count: bad.length }))
    lines.push(bullets(bad.map((row) => `${code(row.file)}: ${row.graded.filter((item) => ['unsupported', 'dead'].includes(item.grade)).map((item) => `${GRADE_LABEL[item.grade]} ${hostOf(item.url)}`).join(', ')}`)))
  }
  lines.push('', t('method'))
  return lines.join('\n')
}
