// Busca por começo de palavra (T196, 08/12/2026). A busca da E-Com Plus só casa palavra inteira: "10x10" não achava "10x10x4",
// "brigadeiro" perdia "brigadeiros". Aqui a consulta de hoje (multi_match em name e keywords) continua valendo e ganha uma
// alternativa de peso maior: cada palavra digitada vale como começo de palavra (todas precisam aparecer), em nome e palavras-chave.
// A biblioteca monta o multi_match em src/methods/set-search-term.js (@ecomplus/search-engine); se o formato mudar, nada é alterado.

const MIN_PREFIX = 3
const LUCENE_SPECIAL = /([+\-=&|><!(){}[\]^"~*?:\\/])/g

export const prefixQuery = term => String(term || '')
  .toLowerCase()
  .split(/\s+/)
  .filter(Boolean)
  // palavra curta ("8", "2", "cx") fica exata: "8*" casaria "8x4x3" e vira ruído
  .map(word => `${word.replace(LUCENE_SPECIAL, '\\$1')}${word.length >= MIN_PREFIX ? '*' : ''}`)
  .join(' AND ')

// Chamar depois de ecomSearch.reset() (como resetEcomSearch faz): sem reset, o termo antigo ficaria no bool junto com o novo.
export const setPrefixSearchTerm = (ecomSearch, term) => {
  ecomSearch.setSearchTerm(term)
  const query = prefixQuery(term)
  const must = ecomSearch.dsl && ecomSearch.dsl.query && ecomSearch.dsl.query.bool && ecomSearch.dsl.query.bool.must
  const index = query && Array.isArray(must)
    ? must.findIndex(rule => rule.multi_match && rule.multi_match.query === term)
    : -1
  if (index > -1) {
    must[index] = {
      bool: {
        minimum_should_match: 1,
        should: [
          { multi_match: { query: term, fields: ['name^3', 'keywords^3'] } },
          {
            query_string: {
              query,
              fields: ['name', 'keywords'],
              default_operator: 'AND',
              analyze_wildcard: true,
              boost: 6
            }
          }
        ]
      }
    }
  }
  return ecomSearch
}
