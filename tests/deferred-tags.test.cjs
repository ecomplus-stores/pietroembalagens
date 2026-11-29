// Ficha 15, item 5: GTM e Meta Pixel depois do load, checkout na hora.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ejs = require('ejs')

const helpers = path.resolve(__dirname, '../template/pages/@/helpers')
const widget = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../content/widgets', name + '.json'), 'utf8'))

async function renderHead (widgets) {
  const include = async (file, data) => {
    if (file.startsWith('@/helpers/')) {
      const src = fs.readFileSync(path.join(helpers, file.slice('@/helpers/'.length) + '.ejs'), 'utf8')
      return ejs.render(src, { include, ...data }, { async: true })
    }
    return '<!--original ' + file + '-->'
  }
  const src = fs.readFileSync(path.join(helpers, 'widgets-append.ejs'), 'utf8')
  return ejs.render(src, { _: { widgets }, opt: {}, field: 'headAppend', include }, { async: true })
}

const scripts = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1])

function makeBrowser (pathname, readyState = 'loading') {
  const listeners = {}
  const injected = []
  const idle = []
  const timers = []
  const doc = {
    readyState,
    getElementsByTagName: () => [{ parentNode: { insertBefore: el => injected.push(el.src) } }],
    createElement: () => ({})
  }
  const win = {
    location: { pathname },
    document: doc,
    storefront: { context: { _id: 'x', name: 'Loja', body: { _id: 'abc' } } },
    addEventListener: (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn) },
    removeEventListener: (ev, fn) => { listeners[ev] = (listeners[ev] || []).filter(f => f !== fn) },
    requestIdleCallback: (fn, opts) => idle.push({ fn, opts }),
    setTimeout: (fn, ms) => timers.push({ fn, ms })
  }
  win.window = win
  const ctx = vm.createContext(win)
  const emit = ev => (listeners[ev] || []).slice().forEach(fn => fn({ type: ev }))
  return { win, ctx, injected, idle, timers, emit, listeners, doc }
}

const widgets = () => [
  { pkg: '@ecomplus/widget-tag-manager', ...widget('tag-manager') },
  { pkg: '@ecomplus/widget-fb-pixel', ...widget('fb-pixel') }
]

async function boot (pathname, readyState) {
  const html = await renderHead(widgets())
  const b = makeBrowser(pathname, readyState)
  scripts(html).forEach(code => vm.runInContext(code, b.ctx))
  return { html, ...b }
}

test('os widgets de GTM e Meta Pixel continuam ativos e com as mesmas opcoes (so o carregamento muda)', () => {
  assert.equal(widget('tag-manager').active, true)
  assert.equal(widget('tag-manager').options.gtmContainerId, 'GTM-PC6LB8B')
  assert.equal(widget('fb-pixel').active, true)
  assert.equal(widget('fb-pixel').options.fbqContainerId, '628804275704497')
})

test('fora do checkout nada e baixado antes do load; fila do dataLayer e do fbq ja existe', async () => {
  const b = await boot('/caixa-de-acetato')
  assert.deepEqual(b.injected, [])
  const dl = b.win.dataLayer
  assert.equal(dl[0].storefront, true)
  assert.equal(dl[0].resourceId, 'abc')
  assert.equal(dl[1].event, 'gtm.js')
  assert.equal(typeof b.win.fbq, 'function')
  assert.deepEqual(Array.from(b.win.fbq.queue, a => a[0] + ':' + a[1]), ['init:628804275704497', 'track:PageView'])
})

test('depois do load espera ocioso (ate 3 s) e entao carrega GTM e Meta uma vez so', async () => {
  const b = await boot('/')
  b.emit('load')
  assert.deepEqual(b.injected, [])
  assert.equal(b.idle.length, 1)
  assert.equal(b.idle[0].opts.timeout, 3000)
  b.idle[0].fn()
  b.idle[0].fn()
  assert.deepEqual(b.injected.sort(), [
    'https://connect.facebook.net/en_US/fbevents.js',
    'https://www.googletagmanager.com/gtm.js?id=GTM-PC6LB8B'
  ])
})

test('1a interacao antes do load espera o load; depois do load carrega na hora', async () => {
  const b = await boot('/')
  b.emit('pointerdown')
  assert.deepEqual(b.injected, [])
  b.emit('load')
  assert.equal(b.injected.length, 2)
  assert.equal(b.idle.length, 0)
  const c = await boot('/categoria', 'complete')
  assert.equal(c.idle.length, 1)
  c.emit('scroll')
  assert.equal(c.injected.length, 2)
  assert.equal((c.listeners.scroll || []).length, 0, 'tira os ouvintes depois de disparar')
})

test('sem requestIdleCallback cai em setTimeout de 3 s', async () => {
  const html = await renderHead(widgets())
  const b = makeBrowser('/', 'complete')
  delete b.win.requestIdleCallback
  scripts(html).forEach(code => vm.runInContext(code, b.ctx))
  assert.equal(b.timers.length, 1)
  assert.equal(b.timers[0].ms, 3000)
  b.timers[0].fn()
  assert.equal(b.injected.length, 2)
})

test('checkout (/app) carrega GTM e Meta na hora, sem esperar load', async () => {
  for (const p of ['/app', '/app/', '/app/index.html']) {
    const b = await boot(p)
    assert.equal(b.injected.length, 2, p)
  }
  const b = await boot('/apple-embalagem')
  assert.equal(b.injected.length, 0, '/apple... nao e checkout')
})

test('partytown ligado ou sem opcoes: usa o partial original do widget', async () => {
  const w = widgets()
  w[0].options = { ...w[0].options, partytown: true }
  const html = await renderHead(w)
  assert.match(html, /original @ecomplus\/widget-tag-manager\/src\/append\/head/)
  assert.doesNotMatch(html, /gtm\.js\?id=/)
})

test('se o agendador faltar, as tags carregam na hora (sem perder GTM/Meta)', async () => {
  const html = await renderHead(widgets())
  const code = scripts(html).filter(s => !s.includes('w.peDeferTag = function'))
  const b = makeBrowser('/')
  code.forEach(c => vm.runInContext(c, b.ctx))
  assert.equal(b.injected.length, 2)
})

test('hash do service worker do checkout inclui o loader adiado', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../storefront.webpack.js'), 'utf8')
  for (const name of ['widgets-append', 'deferred-tag-scheduler', 'deferred-tag-gtm', 'deferred-tag-fb-pixel']) {
    assert.ok(src.includes("'" + name + "'"), name)
    assert.ok(fs.existsSync(path.join(helpers, name + '.ejs')), name)
  }
})
