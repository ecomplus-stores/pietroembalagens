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

test('firebase.json declares valid 301 redirects without duplicate sources or loops', () => {
  const redirects = hosting.redirects || []
  const sources = redirects.map(entry => entry.source)
  assert.equal(new Set(sources).size, sources.length, 'Redirect sources must be unique')
  assert.equal(redirects.length, 206)

  for (const entry of redirects) {
    assert.equal(entry.type, 301, 'Redirect type must be 301 for ' + entry.source)
    assert.ok(entry.source.startsWith('/'), 'Source must start with /: ' + entry.source)
    assert.ok(entry.destination.startsWith('/'), 'Destination must start with /: ' + entry.destination)
    assert.ok(!sources.includes(entry.destination), 'Redirect loop detected to ' + entry.destination)
  }

  const expected = [
    ['/3-brigadeiros-ou-doces-c700', '/3-brigadeiros-ou-doces'],
    ['/caixas-para-presente', '/caixas-para-presente-cosmeticos'],
    ['/acessorios-utensilios', '/confeitaria'],
    ['/forminhas-para-doces-tradicional', '/tradicionais'],
    ['/bico-de-congeitar-folha', '/bico-de-confeitar-folha'],
    ['/caixa-branca-para-10-brigadeiros-18x9x3', '/caixas-embalagens-para-doces-e-brigadeiro'],
    ['/embalagem-para-4-doces-natal---modelo-papainoel--pacote-10-und-c755-c565-c857', '/embalagem-para-4-doces-natal-modelo-papai-noel-pacote-10-und'],
    ['/caixa-branca-para-12-doces-15x125x3', '/12-brigadeiros-ou-doces'],
    ['/natal-2023', '/caixas-tema-natal'],
    ['/pascoa-2024', '/pascoa'],
    ['/caixa-de-acetato-transparente-20x14x4', '/caixa-de-acetato'],
    ['/caixa-para-1-mini-panetone-e-6-brigadeiros-pinheiro-23x12x12-kraft-05-unidades', '/caixa-para-1-mini-panetone-e-6-brigadeiros-pinheiro-23x12x12-kraft-05-unidades-c197'],
    ['/Embalagens-para-brigadeiro-doces-docinhos-trufas-bombom', '/caixas-embalagens-para-doces-e-brigadeiro']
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
    ['/3-brigadeiros-ou-doces-c700?utm_source=teste', '/3-brigadeiros-ou-doces?utm_source=teste'],
    ['/caixas-para-presente', '/caixas-para-presente-cosmeticos'],
    ['/caixas-para-presente/?utm_source=gsc', '/caixas-para-presente-cosmeticos?utm_source=gsc'],
    ['/acessorios-utensilios?utm_source=teste', '/confeitaria?utm_source=teste'],
    ['/forminhas-para-doces-tradicional/', '/tradicionais'],
    ['/bico-de-congeitar-folha?gclid=123', '/bico-de-confeitar-folha?gclid=123'],
    ['/caixa-branca-para-12-doces-15x125x3', '/12-brigadeiros-ou-doces'],
    ['/caixa-branca-para-12-doces-15x125x3/?utm_source=gsc', '/12-brigadeiros-ou-doces?utm_source=gsc'],
    ['/10---embalagens-plsticas-para-6-doces-com-bero-fixo---pacote-c/10-unidades', '/embalagem-para-6-brigadeiros-doces-docinhos'],
    ['/embalagem-para-4-doces-natal---modelo-papainoel--pacote-10-und-c755-c565-c857', '/embalagem-para-4-doces-natal-modelo-papai-noel-pacote-10-und'],
    ['/natal-2023', '/caixas-tema-natal'],
    ['/pascoa-2025---linha-mimo?utm_campaign=pascoa', '/pascoa?utm_campaign=pascoa'],
    // T129 Pixel: sources com '/' interno, '-' final, '_' e maiúscula (o Firebase casa letra por letra)
    ['/saco-transparente-adesivado-para-biscoitos-10x153-aba-pt-c/100-un?utm=teste', '/saquinho-transparente-pietro-embalagens?utm=teste'],
    ['/10-caixas-branca-montada-para-9-doces-11x11x4-pct-c/10-unid', '/9-brigadeiros-ou-doces'],
    ['/10---placas-bero-de-acetato-para-doces---06-cavidades-de-35cm-x-35cm---pacote-c/-10-unidades', '/caixa-de-acetato'],
    ['/caixa-de-acetato-transparente-p/4-doces-17x4x35', '/caixa-de-acetato'],
    ['/caixas-embalagens-para-doces-e-brigadeiro/12-brigadeiros-ou-doces', '/12-brigadeiros-ou-doces'],
    ['/10-caixas-natal-para-6-brigadeiros-modelo-flor-natal-pct-c-10-unid-', '/embalagem-para-6-brigadeiros-doces-docinhos'],
    ['/05-caixas-para-panetone-de-500g-verde-natalina-17-5x17-5x20-', '/caixas-para-mini-panetone'],
    ['/embalagem-para-100-brigadeiros-para-delivery-branca-pacote-com-05-und_35x35', '/100-brigadeiros-ou-doces'],
    ['/caixa-branca-para-15-doces-17x12-5x3', '/15-brigadeiros-ou-doces'],
    ['/caixa-kraft-para-15-doces-17x12-5x3-promocoes-de-caixas', '/15-brigadeiros-ou-doces'],
    ['/embalagem-para-mini-bolo-24x24x12-kraft-pacote-05-unid', '/embalagem-para-mini-bolo-24x24x12-branco-pacote-05-unid'],
    ['/kit-mais-vendidos-linha-padrao-pietro-embalagens', '/super-kits-caixas-para-doces'],
    ['/Embalagens-para-brigadeiro-doces-docinhos-trufas-bombom?gclid=abc', '/caixas-embalagens-para-doces-e-brigadeiro?gclid=abc'],
    // 404 do Search Console (exportação de 03/12): produtos excluídos e categorias do site antigo
    ['/cod-9911-bwb---forma-acetato-com-silicone---tablete-triangulo', '/formas-para-chocolate'],
    ['/corante-soft-gel-concentrado-azul-mago-15g-1-unidade?utm_source=gsc', '/corante-soft-gel?utm_source=gsc'],
    ['/forminhas-p/brigadeiros-impermevel-branca-n5-reiki--100-unid', '/forminhas-impermeaveis'],
    ['/caixa-alta-com-berco-para-16-brigadeiros-kraft-e-tampa-de-acetato-', '/16-brigadeiros-ou-doces'],
    ['/sacolas-branca-delivery-m-26x23x17-pietro-embalagens-c744', '/sacolas-branca-delivery-m-26x23x17-pietro-embalagens'],
    ['/05-caixas-para-panetone-de-500g-branca-17-5x17-5x20.html', '/caixas-para-mini-panetone'],
    ['/forminhas-para-brigadeiros-tiffany-n4-reiki-100-unid.', '/forminhas-para-brigadeiros-tiffany-n4-reiki-100-unid'],
    ['/forminhas/tradicionais.html', '/tradicionais'],
    ['/caixas-embalagens-para-doces-e-brigadeiro/01-brigadeiro-ou-doce.html', '/um-brigadeiro-ou-doce'],
    ['/caixas-tematicas/halloween.html', '/caixas-para-halloween']
  ]

  for (const [requestPath, expectedLocation] of cases) {
    const response = await fetch(origin + requestPath, { redirect: 'manual', signal: AbortSignal.timeout(5000) })
    assert.equal(response.status, 301, requestPath + ' status')
    assert.equal(response.headers.get('location'), expectedLocation, requestPath + ' location')
  }
})
