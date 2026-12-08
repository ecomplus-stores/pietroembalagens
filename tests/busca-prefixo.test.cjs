const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const babel = require('@babel/core')
const root = path.resolve(__dirname, '..')

// Carrega o módulo real (ESM) da busca, sem build
const file = path.join(root, 'template/js/custom-js/js/search-prefix.js')
const load = () => {
  const source = fs.readFileSync(file, 'utf8')
  const code = babel.transformSync(source, { filename: file, presets: [['@babel/preset-env', { targets: { node: '20' } }]], babelrc: false, configFile: false }).code
  const module = { exports: {} }
  vm.runInNewContext(code, { module, exports: module.exports })
  return module.exports
}

// Imita @ecomplus/search-engine 2.6.1 (src/methods/set-search-term.js): multi_match em name e keywords, dentro de query.bool.must
const fakeSearch = () => ({
  dsl: { query: { bool: { filter: [{ term: { visible: true } }], must: [] } } },
  setSearchTerm (term) {
    this.dsl.query.bool.must.push({ multi_match: { query: term, fields: ['name', 'keywords'] } })
    this.dsl.suggest = { text: term }
    return this
  }
})

test('busca por começo de palavra: duas medidas, palavra e plural entram como prefixo (todas as palavras)', () => {
  const { prefixQuery } = load()
  assert.equal(prefixQuery('10x10'), '10x10*')
  assert.equal(prefixQuery('  Caixa   15X15 '), 'caixa* AND 15x15*')
  assert.equal(prefixQuery('brigadeiro'), 'brigadeiro*')
})

test('palavra de 1 ou 2 caracteres fica exata (sem coringa); a partir de 3 vira prefixo', () => {
  const { prefixQuery } = load()
  assert.equal(prefixQuery('8 doces'), '8 AND doces*')
  assert.equal(prefixQuery('cx 2'), 'cx AND 2')
  assert.equal(prefixQuery('6x6'), '6x6*')
})

test('caracteres especiais do Lucene são escapados (não quebram nem viram operador)', () => {
  const { prefixQuery } = load()
  assert.equal(prefixQuery('a+b'), 'a\\+b*')
  assert.equal(prefixQuery('+'), '\\+')
  assert.equal(prefixQuery('(x) "y"'), '\\(x\\)* AND \\"y\\"*')
  assert.equal(prefixQuery('a:b'), 'a\\:b*')
  assert.equal(prefixQuery('***'), '\\*\\*\\**')
})

test('termo vazio ou só espaço: não monta consulta de prefixo', () => {
  const { prefixQuery } = load()
  assert.equal(prefixQuery(''), '')
  assert.equal(prefixQuery('   '), '')
})

test('setPrefixSearchTerm: mantém a regra de hoje, soma o prefixo com peso maior e preserva filtros e sugestão', () => {
  const { setPrefixSearchTerm } = load()
  const search = fakeSearch()
  setPrefixSearchTerm(search, 'caixa 10x10')
  const dsl = JSON.parse(JSON.stringify(search.dsl)) // fora do contexto isolado do vm
  const must = dsl.query.bool.must
  assert.equal(must.length, 1)
  const { should, minimum_should_match: min } = must[0].bool
  assert.equal(min, 1)
  assert.deepEqual(should[0].multi_match, { query: 'caixa 10x10', fields: ['name^3', 'keywords^3'] })
  assert.equal(should[1].query_string.query, 'caixa* AND 10x10*')
  assert.deepEqual(should[1].query_string.fields, ['name', 'keywords'])
  assert.equal(should[1].query_string.default_operator, 'AND')
  assert.equal(should[1].query_string.analyze_wildcard, true)
  assert.ok(should[1].query_string.boost > 1)
  assert.deepEqual(dsl.query.bool.filter, [{ term: { visible: true } }])
  assert.equal(dsl.suggest.text, 'caixa 10x10')
})

test('se a biblioteca mudar o formato (multi_match não encontrado), não altera nada: a busca de hoje segue valendo', () => {
  const { setPrefixSearchTerm } = load()
  const search = fakeSearch()
  search.setSearchTerm = function () { this.dsl.query.bool.must.push({ outra_coisa: true }); return this }
  setPrefixSearchTerm(search, 'caixa')
  assert.deepEqual(JSON.parse(JSON.stringify(search.dsl.query.bool.must)), [{ outra_coisa: true }])
})

test('com a biblioteca real (@ecomplus/search-engine): o multi_match de hoje existe e é trocado pelo bool, mantendo filtro e sugestão', () => {
  const { setPrefixSearchTerm } = load()
  const EcomSearch = require('@ecomplus/search-engine')
  const real = new EcomSearch(51395)
  real.setSearchTerm('10x10')
  assert.ok(real.dsl.query.bool.must.some(rule => rule.multi_match && rule.multi_match.query === '10x10'), 'formato da biblioteca mudou: revisar search-prefix.js')
  const search = new EcomSearch(51395)
  setPrefixSearchTerm(search, '10x10')
  const dsl = JSON.parse(JSON.stringify(search.dsl))
  assert.equal(dsl.query.bool.must.length, 1)
  assert.equal(dsl.query.bool.must[0].bool.should[1].query_string.query, '10x10*')
  assert.deepEqual(dsl.query.bool.filter, [{ term: { visible: true } }])
  assert.equal(dsl.suggest.text, '10x10')
})
