const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { once } = require('node:events')
const superstatic = require('superstatic').default

const hosting = require('../firebase.json').hosting

async function startServer (t, config) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pietro-redirects-'))
  fs.mkdirSync(path.join(directory, 'public'), { recursive: true })
  const app = superstatic({ cwd: directory, config: { ...structuredClone(config), public: 'public' }, fallthrough: false })
  const instance = http.createServer((request, response) => app(request, response, error => {
    response.statusCode = error ? 500 : 404
    response.end(error ? 'QA server error' : 'Not found')
  }))
  instance.listen(0, '127.0.0.1')
  await once(instance, 'listening')
  t.after(async () => {
    await new Promise(resolve => instance.close(resolve))
    fs.rmSync(directory, { recursive: true, force: true })
  })
  return 'http://127.0.0.1:' + instance.address().port
}

test('firebase.json declares valid 301 redirects without duplicate sources', () => {
  const redirects = hosting.redirects || []
  const sources = redirects.map(entry => entry.source)
  assert.equal(new Set(sources).size, sources.length, 'Redirect sources must be unique')

  const expected = [
    ['/3-brigadeiros-ou-doces-c700', '/3-brigadeiros-ou-doces'],
    ['/caixa-branca-para-10-brigadeiros-18x9x3', '/caixas-embalagens-para-doces-e-brigadeiro']
  ]
  for (const [source, destination] of expected) {
    const rule = redirects.find(entry => entry.source === source)
    assert.ok(rule, 'Missing redirect for ' + source)
    assert.equal(rule.destination, destination)
    assert.equal(rule.type, 301)
  }
})

test('Firebase Superstatic applies 301 redirects with trailing slash and query string preserved', async t => {
  const origin = await startServer(t, hosting)
  const cases = [
    ['/caixa-branca-para-10-brigadeiros-18x9x3', '/caixas-embalagens-para-doces-e-brigadeiro'],
    ['/caixa-branca-para-10-brigadeiros-18x9x3/', '/caixas-embalagens-para-doces-e-brigadeiro'],
    ['/caixa-branca-para-10-brigadeiros-18x9x3?utm_source=teste', '/caixas-embalagens-para-doces-e-brigadeiro?utm_source=teste'],
    ['/3-brigadeiros-ou-doces-c700', '/3-brigadeiros-ou-doces'],
    ['/3-brigadeiros-ou-doces-c700?utm_source=teste', '/3-brigadeiros-ou-doces?utm_source=teste']
  ]

  for (const [requestPath, expectedLocation] of cases) {
    const response = await fetch(origin + requestPath, { redirect: 'manual', signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 301, requestPath + ' status')
    assert.equal(response.headers.get('location'), expectedLocation, requestPath + ' location')
  }
})
