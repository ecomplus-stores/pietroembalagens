const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const ejs = require('ejs')
const babel = require('@babel/core')
const Vue = require('vue')

Vue.config.productionTip = false
Vue.config.devtools = false

const root = path.resolve(__dirname, '..')
const sectionsDir = path.join(root, 'template/pages/@/sections')
const layoutDir = path.join(root, 'template/pages/@/layout')

function createTempViews (t) {
  const views = fs.mkdtempSync(path.join(os.tmpdir(), 'seo-onda1-'))
  fs.mkdirSync(path.join(views, '@/sections/inc'), { recursive: true })
  fs.mkdirSync(path.join(views, '@/layout/inc'), { recursive: true })
  t.after(() => fs.rmSync(views, { recursive: true, force: true }))
  return views
}

test('page-title.ejs: usa metafield seo.h1 sem alterar _.state.name e cai no fallback quando vazio', async () => {
  const renderPageTitle = (state, opt = {}) => ejs.renderFile(
    path.join(sectionsDir, 'page-title.ejs'),
    { _: { state }, opt },
    { async: true }
  )

  const stateWithSeoH1 = {
    name: 'Caixas P/ Doces',
    metafields: [
      { _id: '645995294bd2e929c1f2d64f', namespace: 'outro', field: 'h1', value: 'Ignorar' },
      { _id: '645995294bd2e929c1f2d650', namespace: 'seo', field: 'h1', value: '  Embalagem e Caixa para Brigadeiro & Doces  ' }
    ]
  }
  const htmlOverride = await renderPageTitle(stateWithSeoH1)
  assert.match(htmlOverride, /<h1 class="my-0">\s*Embalagem e Caixa para Brigadeiro &amp; Doces\s*<\/h1>/)
  assert.equal(stateWithSeoH1.name, 'Caixas P/ Doces')

  const htmlOptWins = await renderPageTitle(stateWithSeoH1, { title: 'Título da Seção' })
  assert.match(htmlOptWins, /<h1 class="my-0">\s*Título da Seção\s*<\/h1>/)

  const htmlBlankFallback = await renderPageTitle({
    name: 'Caixa para Doces',
    metafields: [{ _id: '645995294bd2e929c1f2d651', namespace: 'seo', field: 'h1', value: '   ' }]
  })
  assert.match(htmlBlankFallback, /<h1 class="my-0">\s*Caixa para Doces\s*<\/h1>/)

  const htmlCmsTitle = await renderPageTitle({ title: 'Blog Pietro', name: 'ignored' })
  assert.match(htmlCmsTitle, /<h1 class="my-0">\s*Blog Pietro\s*<\/h1>/)
})

test('category-retail.ejs + retail-grid.ejs: filtra por _id da categoria e emite data-category-ids (inclusive subcategorias)', async t => {
  const views = createTempViews(t)
  fs.copyFileSync(path.join(sectionsDir, 'inc/retail-grid.ejs'), path.join(views, '@/sections/inc/retail-grid.ejs'))
  fs.copyFileSync(path.join(sectionsDir, 'inc/group-sort.ejs'), path.join(views, '@/sections/inc/group-sort.ejs'))
  fs.writeFileSync(path.join(views, '@/sections/inc/product-item.ejs'), '<div data-sku="<%= opt.item.sku %>"></div>')

  const makeSearch = (emptyFirst = false) => {
    const calls = []
    return {
      calls,
      EcomSearch: function () {
        const self = this
        const log = { ids: null, names: null }
        self.dsl = { sort: ['base'] }
        self.setCategoryIds = ids => { log.ids = ids.slice(); return self }
        self.setCategoryNames = names => { log.names = names.slice(); return self }
        self.setSortOrder = () => self
        self.fetch = async () => { calls.push({ ...log }) }
        self.getItems = () => (emptyFirst && calls.length === 1) ? [] : [{ _id: 'p1', sku: 'SKU-1' }]
      }
    }
  }

  // Leaf category with colliding name ("Caixa para Doces")
  const leaf = makeSearch(false)
  const htmlLeaf = await ejs.renderFile(
    path.join(sectionsDir, 'category-retail.ejs'),
    {
      opt: { sort: 'sales' },
      _: {
        EcomSearch: leaf.EcomSearch,
        state: { _id: '6466d629a0e875411e943724', name: 'Caixa para Doces' },
        categories: []
      }
    },
    { async: true, views: [views] }
  )
  assert.deepEqual(leaf.calls[0].ids, ['6466d629a0e875411e943724'])
  assert.equal(leaf.calls[0].names, null)
  assert.match(htmlLeaf, /data-category-ids="\[&#34;6466d629a0e875411e943724&#34;\]"/)
  assert.match(htmlLeaf, /data-categories="\[&#34;Caixa para Doces&#34;\]"/)

  // Parent category without direct products expands to child category IDs
  const parent = makeSearch(true)
  const htmlParent = await ejs.renderFile(
    path.join(sectionsDir, 'category-retail.ejs'),
    {
      opt: { sort: 'sales' },
      _: {
        EcomSearch: parent.EcomSearch,
        state: { _id: 'parent-1', name: 'Confeitaria' },
        categories: [
          { _id: 'child-1', name: 'Bicos', parent: { _id: 'parent-1' } },
          { _id: 'child-2', name: 'Corantes', parent: { _id: 'parent-1' } }
        ]
      }
    },
    { async: true, views: [views] }
  )
  assert.deepEqual(parent.calls[0].ids, ['parent-1'])
  assert.deepEqual(parent.calls[1].ids, ['parent-1', 'child-1', 'child-2'])
  assert.match(htmlParent, /data-category-ids="\[&#34;parent-1&#34;,&#34;child-1&#34;,&#34;child-2&#34;\]"/)
})

test('SearchEngine.js: aplica terms categories._id quando data-category-ids existe e preserva busca por nome sem ele', async () => {
  const file = path.join(root, 'template/js/custom-js/js/SearchEngine.js')
  const code = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file,
    presets: [['@babel/preset-env', { targets: { node: '20' } }]],
    babelrc: false,
    configFile: false
  }).code

  const runWithDataset = async (dataset, propsData) => {
    const mergedFilters = []
    const setNamesCalls = []
    const FakeSearch = function () {
      const self = this
      self.dsl = { sort: [] }
      self.reset = () => self
      self.setSortOrder = () => self
      self.setPageSize = () => self
      self.setPageNumber = () => self
      self.setSearchTerm = () => self
      self.setCategoryNames = names => { setNamesCalls.push(names); return self }
      self.setBrandNames = () => self
      self.mergeFilter = filter => { mergedFilters.push(filter); return self }
      self.setSpec = () => self
      self.fetch = async () => {}
      self.getItems = () => []
      self.getTotalCount = () => 0
      self.getBrands = () => []
      self.getCategories = () => []
      self.getSpecs = () => []
      self.getTermSuggestions = () => []
    }
    const mocks = {
      '@ecomplus/i18n': new Proxy({}, { get: (_, k) => String(k) }),
      '@ecomplus/utils': { i18n: v => v },
      lozad: { __esModule: true, default: () => ({ observe () {} }) },
      '@ecomplus/search-engine': { __esModule: true, default: FakeSearch },
      '@linusborg/vue-simple-portal': { Portal: {} },
      '@ecomplus/storefront-components/src/ABackdrop.vue': { __esModule: true, default: {} },
      '@ecomplus/storefront-components/src/ProductCard.vue': { __esModule: true, default: {} },
      '@ecomplus/storefront-twbs': { isMobile: false, isScreenLg: true }
    }
    const module = { exports: {} }
    vm.runInNewContext(code, {
      module,
      exports: module.exports,
      require: id => mocks[id],
      document: { getElementById: () => ({ dataset }) },
      console,
      setTimeout,
      Date,
      URLSearchParams
    }, { filename: file })
    const vmApp = new Vue({ ...module.exports.default, propsData, render: h => h('div') })
    await new Promise(resolve => setTimeout(resolve, 60))
    return { vmApp, mergedFilters, setNamesCalls }
  }

  // With data-category-ids on colliding category name
  const withIds = await runWithDataset(
    { categoryIds: JSON.stringify(['6466d629a0e875411e943724']) },
    { categories: ['Caixa para Doces'], isFixedCategories: true }
  )
  assert.deepEqual(
    withIds.mergedFilters.map(f => JSON.parse(JSON.stringify(f))),
    [{ terms: { 'categories._id': ['6466d629a0e875411e943724'] } }]
  )
  withIds.vmApp.clearFilters()
  assert.deepEqual(
    JSON.parse(JSON.stringify(withIds.mergedFilters.at(-1))),
    { terms: { 'categories._id': ['6466d629a0e875411e943724'] } }
  )

  // Without data-category-ids (fallback preserves categories.name)
  const withoutIds = await runWithDataset(
    {},
    { categories: ['Caixas P/ Doces'], isFixedCategories: true }
  )
  assert.deepEqual(
    withoutIds.mergedFilters.map(f => JSON.parse(JSON.stringify(f))),
    [{ terms: { 'categories.name': ['Caixas P/ Doces'] } }]
  )
})

test('menu.ejs e header.ejs: excluem categorias aposentadas e a duplicata antiga de caixas-com-berco', async t => {
  const views = createTempViews(t)
  fs.writeFileSync(path.join(views, '@/layout/inc/header-v2.ejs'), '<%= menuCategories.map(c => c._id + ":" + c.slug).join(",") %>')
  const categories = [
    { _id: '646c1067a0e875411e991354', name: 'Caixas com berço', slug: 'caixas-com-berco' },
    { _id: '64a3fb045e60690370532e46', name: 'Caixas com berço', slug: 'caixas-com-berco', parent: { slug: 'caixas-embalagens-para-doces-e-brigadeiro' } },
    { _id: 'c700', name: '03 brigadeiros', slug: '3-brigadeiros-ou-doces-c700' },
    { _id: 'acess', name: 'Acessórios/utensílios', slug: 'acessorios-utensilios' },
    { _id: 'ftrad', name: 'Forminha tradicional', slug: 'forminhas-para-doces-tradicional' }
  ]
  const baseLocals = {
    _: {
      categories,
      cms: name => name === 'header'
        ? { pe_header_v2: { enabled: true }, categories_list: { featured: [] }, marketing_stripe: {} }
        : name === 'menu' ? {} : {},
      lodash: {
        sortBy: arr => arr,
        groupBy: (arr, fn) => arr.reduce((acc, item) => {
          const k = fn(item)
          ;(acc[k] = acc[k] || []).push(item)
          return acc
        }, {})
      },
      settings: { theme: {} },
      dictionary: () => ''
    }
  }
  const menuHtml = await ejs.renderFile(path.join(layoutDir, 'menu.ejs'), baseLocals, { async: true, views: [views] })
  assert.match(menuHtml, /c-646c1067a0e875411e991354/)
  assert.doesNotMatch(menuHtml, /64a3fb045e60690370532e46/)
  assert.doesNotMatch(menuHtml, /3-brigadeiros-ou-doces-c700/)
  assert.doesNotMatch(menuHtml, /acessorios-utensilios/)
  assert.doesNotMatch(menuHtml, /forminhas-para-doces-tradicional/)

  const headerHtml = await ejs.renderFile(path.join(layoutDir, 'header.ejs'), baseLocals, { async: true, views: [views] })
  assert.equal(headerHtml.trim(), '646c1067a0e875411e991354:caixas-com-berco')
})
