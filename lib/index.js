import path from 'node:path'
import { createI18n } from './kit/i18n.js'
import { assertReadAuthorized } from './kit/authorization.js'
import { readText, statSafe, walk } from './kit/fsx.js'
import { createLogger, registerCommand, registerTool } from './kit/host.js'
import { checkText } from './core/grade.js'
import { hostOf, renderBatch, renderReport } from './core/render.js'
import { gradeCounts } from './core/cite.js'
import { en, zh } from './i18n.js'

export const name = 'dsh-source-check'
export const inject = ['tools', 'commands']

const DEFAULT_CONFIG = {
  locale: 'auto',
  maxCitations: 25,
  timeoutMs: 8000,
  fetchImpl: null,
  offline: false,
}

const TEXT_EXTENSIONS = ['.md', '.markdown', '.txt', '.html', '.htm']

export function apply(ctx, config = {}) {
  const settings = { ...DEFAULT_CONFIG, ...config }
  const t = createI18n({ en, zh }, { locale: settings.locale }).t
  const log = createLogger(ctx, name)
  const disposers = []

  const options = (extra = {}) => ({
    timeoutMs: settings.timeoutMs,
    fetchImpl: settings.fetchImpl ?? undefined,
    limit: settings.maxCitations,
    offline: settings.offline || extra.offline === true,
  })

  const checkSource = async (text, extra = {}) => {
    const result = await checkText(text, options(extra))
    log.info(`graded ${result.graded.length}/${result.citations.length} citations`)
    return { result, text: renderReport(result, t) }
  }

  const checkFiles = async (target, ...sources) => {
    const resolved = await assertReadAuthorized(path.resolve(target), sources, {
      deniedMessage: t('unauthorized'),
    })
    const info = await statSafe(resolved)
    if (!info) throw new Error(t('notFound', { path: resolved }))
    const files = info.isFile()
      ? TEXT_EXTENSIONS.includes(path.extname(resolved).toLowerCase())
        ? [resolved]
        : []
      : (await walk(resolved, { maxDepth: 2 }))
          .filter((entry) => !entry.dir && TEXT_EXTENSIONS.includes(path.extname(entry.name).toLowerCase()))
          .map((entry) => entry.path)
          .sort()
    if (!files.length) throw new Error(t('unsupportedType', { path: resolved }))
    if (files.length > 25) throw new Error(t('tooMany', { count: files.length }))
    const rows = []
    for (const file of files) {
      const text = (await readText(file)) ?? ''
      const result = await checkText(text, options())
      rows.push({ file: path.relative(resolved, file) || path.basename(file), graded: result.graded })
    }
    log.info(`graded ${rows.length} files`)
    return renderBatch(rows, t)
  }

  const run = async (raw, ...sources) => {
    const value = String(raw ?? '').trim()
    if (!value) return t('usage')
    const offline = /(^|\s)--offline(\s|$)/.test(value)
    const body = value.replace(/(^|\s)--offline(\s|$)/, ' ').trim()
    if (!body) return t('usage')
    const asPath = await statSafe(path.resolve(body))
    if (asPath?.isFile()) return checkFiles(body, ...sources)
    return (await checkSource(body, { offline })).text
  }

  disposers.push(
    registerCommand(ctx, {
      name: 'src-check',
      description: 'Open every link in an answer and grade it: supported, partial, unsupported, dead. Reports numbers that do not appear in the source.',
      input: '<text|file> [--offline]',
      handler: async (raw, invocation) => run(raw, ctx, invocation),
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'source_check',
      description:
        'Open every citation in an answer and grade it against the page it points to: supported, partial, unsupported, dead or unreachable, with the claim sentence and the numbers that do not appear in the source. Use before forwarding an answer that cites links, or when the user asks "is this actually sourced". Pass offline=true to extract citations without opening them.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', description: 'The answer or paragraph containing links' },
          offline: { type: 'boolean', description: 'Extract and list citations without opening them' },
        },
        required: ['text'],
      },
      async execute(args) {
        return (await checkSource(String(args.text ?? ''), { offline: args.offline === true })).text
      },
    }),
  )

  disposers.push(
    registerTool(ctx, {
      name: 'source_check_docs',
      description:
        'Run the citation check over one file or a folder of Markdown and text files, and return which file carries the worst citation. Use for a report folder, a docs set or a set of generated pages before publishing.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string', description: 'File, or directory to scan two levels deep' },
          offline: { type: 'boolean', description: 'Do not open links, only count them' },
        },
        required: ['path'],
      },
      async execute(args, exec) {
        const target = typeof args?.path === 'string' ? args.path.trim() : ''
        if (!target) throw new Error(t('usage'))
        const previousOffline = settings.offline
        if (args.offline === true) settings.offline = true
        try {
          return await checkFiles(target, ctx, exec)
        } finally {
          settings.offline = previousOffline
        }
      },
    }),
  )

  return () => {
    for (const dispose of disposers) {
      try {
        dispose?.()
      } catch {
        // Disposal is best effort.
      }
    }
  }
}

export { hostOf, gradeCounts }
