import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply, name, inject } from '../src/index.js'
import { claimFor, extractCitations, gradeAgainst, htmlToText } from '../src/core/cite.js'
import { checkText, isBlockedTarget } from '../src/core/grade.js'

function mockCtx() {
  const commands = new Map()
  const tools = new Map()
  return {
    commands,
    tools,
    log() {},
    commandsApi: {
      register(definition) {
        commands.set(definition.name, definition)
        return () => commands.delete(definition.name)
      },
    },
    toolsApi: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
    },
  }
}

const PAGES = {
  'https://good.example/report': '<html><head><title>Annual report</title></head><body><p>Revenue grew 42 percent in 2025 across the region.</p></body></html>',
  'https://empty.example/page': '<html><head><title>Unrelated</title></head><body><p>Cats and dogs and nothing else.</p></body></html>',
}

function fakeFetch(url) {
  if (url.includes('missing.example')) {
    return Promise.resolve({ ok: false, status: 404, headers: { get: () => 'text/html' } })
  }
  const body = PAGES[url]
  if (!body) return Promise.reject(new Error('getaddrinfo ENOTFOUND'))
  return Promise.resolve({
    ok: true,
    status: 200,
    url,
    headers: { get: () => 'text/html; charset=utf-8' },
    arrayBuffer: async () => Buffer.from(body, 'utf8'),
  })
}

test('plugin exposes the DSH contract', () => {
  assert.equal(name, 'dsh-source-check')
  assert.deepEqual([...inject], ['tools', 'commands'])
})

test('citations are extracted once each, markdown and bare', () => {
  const text = 'A [report](https://good.example/report) and https://good.example/report again, plus [x](https://other.example/a).'
  const citations = extractCitations(text)
  assert.equal(citations.length, 2)
  assert.equal(citations[0].url, 'https://good.example/report')
  assert.equal(citations[1].url, 'https://other.example/a')
})

test('the claim is the sentence around the link, not the whole answer', () => {
  const text = 'First sentence is filler. Revenue grew 42 percent in 2025 [report](https://good.example/report). Third sentence.'
  const [citation] = extractCitations(text)
  const claim = claimFor(text, citation)
  assert.match(claim, /Revenue grew 42 percent/)
  assert.ok(!claim.includes('First sentence'))
  assert.ok(!claim.includes('Third sentence'))
})

test('html is reduced to text and title', () => {
  assert.equal(htmlToText('<p>a <b>b</b></p><script>x()</script>'), 'a b')
})

test('grading separates supported, unsupported, dead and unreachable', async () => {
  const text = [
    'Revenue grew 42 percent in 2025 across the region [report](https://good.example/report).',
    'Quarterly momentum was strong across every market segment [other](https://empty.example/page).',
    'A removed page still gets cited [gone](https://missing.example/page).',
    'A host that does not resolve [dns](https://nowhere.example/x).',
  ].join('\n\n')
  const result = await checkText(text, { fetchImpl: fakeFetch, timeoutMs: 2000 })
  const byHost = Object.fromEntries(result.graded.map((item) => [new URL(item.url).host, item.grade]))
  assert.equal(byHost['good.example'], 'supported')
  assert.equal(byHost['empty.example'], 'unsupported')
  assert.equal(byHost['missing.example'], 'dead')
  assert.equal(byHost['nowhere.example'], 'unreachable')
  const good = result.graded.find((item) => item.url.includes('good.example'))
  assert.ok(good.matchedTerms.length >= 2)
})

test('a number that does not appear in the source is called out', () => {
  const page = { ok: true, status: 200, text: 'revenue grew 24 percent', title: 't' }
  const graded = gradeAgainst(
    { url: 'https://good.example/x', label: 'x' },
    'Revenue grew 42 percent in 2025 across the region.',
    page,
  )
  assert.ok(
    graded.missingNumbers.some((number) => number.value === 42 && number.unit === 'percent'),
    `expected 42 percent to be reported as missing, got ${JSON.stringify(graded.missingNumbers)}`,
  )
})

test('offline mode opens nothing and says so', async () => {
  const result = await checkText('See [x](https://good.example/report).', { offline: true })
  assert.equal(result.graded[0].grade, 'unreachable')
  assert.match(result.graded[0].reason, /offline/)
})

test('loopback, private and link-local targets are blocked before opening', async () => {
  const blocked = [
    'http://localhost/health',
    'http://127.0.0.1:3000/admin',
    'http://10.0.0.5/secret',
    'http://192.168.1.2/host',
    'http://172.16.4.2/inside',
    'http://169.254.169.254/meta',
    'http://device.local/internal',
    'http://[::1]/loop',
  ]
  for (const url of blocked) assert.equal(isBlockedTarget(url), true, url)
  const result = await checkText('See [x](http://localhost/health).', { fetchImpl: fakeFetch })
  assert.equal(result.graded[0].grade, 'unreachable')
  assert.match(result.graded[0].reason, /blocked target/)
})

test('tools and commands answer through the host adapters', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dsh-source-'))
  try {
    await writeFile(
      path.join(dir, 'answer.md'),
      'Revenue grew 42 percent in 2025 across the region [report](https://good.example/report).\n\nNo link here.',
    )
    const state = mockCtx()
    const ctx = { ...state, commands: state.commandsApi, tools: state.toolsApi, authorizedPaths: [dir] }
    const dispose = apply(ctx, { locale: 'en', fetchImpl: fakeFetch, timeoutMs: 2000 })

    const single = await state.tools.get('source_check').execute({ text: 'Fact [a](https://missing.example/x).' }, {})
    assert.match(single, /DEAD/)
    assert.match(single, /HTTP 404/)

    const offline = await state.tools.get('source_check').execute({ text: 'Fact [a](https://good.example/report).', offline: true }, {})
    assert.match(offline, /UNREACHABLE/)
    assert.match(offline, /offline mode/)

    const none = await state.tools.get('source_check').execute({ text: 'no links at all' }, {})
    assert.match(none, /No links found/)

    const docs = await state.tools.get('source_check_docs').execute({ path: path.join(dir, 'answer.md') }, {})
    assert.match(docs, /all supported|Citation check across 1 file/i)

    const usage = await state.commands.get('src-check').handler({ rawInput: '' })
    assert.match(usage.text, /Usage/)

    const missing = await state.commands.get('src-check').handler({ rawInput: path.join(dir, 'ghost.md') })
    assert.equal(missing.kind, 'success')

    dispose()
    assert.equal(state.tools.size, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('source_check_docs reports usage instead of TypeError when path is missing', async () => {
  const state = mockCtx()
  const ctx = { ...state, commands: state.commandsApi, tools: state.toolsApi, authorizedPaths: [] }
  const dispose = apply(ctx, { locale: 'en' })
  for (const args of [{}, { path: '   ' }, undefined]) {
    await assert.rejects(
      () => state.tools.get('source_check_docs').execute(args, {}),
      (err) => err instanceof Error && /Usage: \/src-check/.test(err.message) && !(err instanceof TypeError),
    )
  }
  dispose()
})