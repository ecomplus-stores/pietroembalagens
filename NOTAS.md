# 📋 Notas de Desenvolvimento — Pietro Embalagens

Histórico de alterações e decisões técnicas do site [pietroembalagens.com.br](https://www.pietroembalagens.com.br).

---

## 🔐 Acesso e Infraestrutura

| Item | Detalhe |
|------|---------|
| **Painel E-com.plus** | https://app.e-com.plus/#/home |
| **Store ID** | 51395 |
| **GitHub Repo** | https://github.com/ecomplus-stores/pietroembalagens |
| **Branch principal** | `master` |
| **Deploy** | Automático via GitHub Actions a cada push no `master` |
| **Repo local (VM)** | `/home/work/.openclaw/workspace/pietroembalagens` |

---

## 🛡️ Backups

| Data | Tipo | Referência |
|------|------|-----------|
| 29/03/2026 | Branch | `backup-29mar2026` |
| 29/03/2026 | Tag | `v-antes-ajustes-seo` |

Para restaurar: `git checkout backup-29mar2026` ou `git checkout v-antes-ajustes-seo`

---

## ✅ Histórico de Alterações

### 04/12/2026 — 118 redirects 301 para os 404 do Search Console (aprovado por Rafael: "Agora")
- Origem: exportação "Não encontrado (404)" do Search Console de 03/12 (276 linhas, 194 caminhos únicos). 62 já tinham redirect (T128/T129). Entraram 118 novos em `firebase.json` (88 → 206): produtos excluídos para a categoria mais próxima ou para o mesmo produto recadastrado, URLs `.html` do Magento para a categoria atual, 3 links de feed com ponto no fim para o produto que existe.
- Ficaram fora: 10 caminhos de sistema/Magento/subdomínio (`/orders/`, `/@checkout`, `/_roo`, `/customer/account/login/` etc.) e 4 de destino incerto (`/tortas`, `/acompanhar-pedidos/`, `/politica-de-privacidade`, `/compre-no-atacado`).
- Validação: os 206 redirects respondem 301 com o Location certo no superstatic 9.1.0; sem fonte duplicada, sem cadeia, nenhuma fonte é produto, categoria ou marca ativa (conferido na API). Advisor independente: OK para publicar, sem impeditivos; sugestões de destino mais específico aplicadas (5).
- Troca de versão do storefront em 8/12: estes redirects podem não ir junto. Lista completa para reaplicar: `seo/redirects-301-para-reaplicar-apos-8-12.csv` na pasta do projeto do Claude.
- Desfazer: `git revert` deste commit e push no `master` (novo build/deploy Hosting + SSR, ~5 min), seguindo `docs/ROLLBACK-PRODUCAO.md`. Risco baixo: todas as fontes davam 404 antes; navegadores e Google podem manter 301 em cache.

### 22/11/2026 — Pixel PIMI: compra e "ver carrinho" repetidos ~80 vezes (conserto do T84)
- Problema (desde o deploy do PR #133, 20/11 ~15:40 UTC): na confirmação com URL curta o `purchase` entrava ~80 vezes por pedido em ~4 s (10012581 a 10012585) e o `view_cart` foi de ~60/dia para 2.635 em 21/11. Meta, GA4 e os pedidos não foram afetados (só o pixel próprio).
- Causa: a ponte (`content/code.json`) chamava `router.beforeEach`/`router.onError`, mas `window.storefrontApp.router` só tem `afterEach` e `currentRoute`. O erro caía no `catch` do `waitFor`, que tentava de novo a cada 100 ms por 8 s, e cada volta reagendava a compra e registrava mais um `afterEach`. Sem o pedido na URL, cada volta buscava o pedido na API e todas registravam.
- Correção: `waitFor` não repete quando o erro é do callback; cada parte do início fica isolada; trava em memória enquanto a busca do pedido está em andamento; o fallback do T84 agora vem por aviso do `checkout.js` (que tem o router de verdade), evento `pe:confirmation-chunk-error`.
- Testes: `tests/pimi-purchase-fallback.test.cjs` reescrito com o router no formato real (no código antigo: 12 compras e 4 "ver carrinho"; no novo: 1 e 1) e 1 teste novo em `tests/pix-confirmacao.test.cjs`.
- Rollback: `git revert -m 1` do merge e novo deploy (~3 min). Sem chave.

### 20/11/2026 — Pix: QR aparece mesmo se a loja publicar no meio da compra (T115)
- Problema (19/11): cada deploy apaga os `chunk.*.js` da versão anterior. A tela de confirmação só era baixada depois do `/@checkout.json`; quem abriu o checkout antes de um deploy e finalizou depois ficava parado na etapa 2, sem aviso (ChunkLoadError), com o pedido já criado e sem o QR. Testes do Rafael 10012569/10012570 caíram nisso.
- Correção em `template/js/custom-js/checkout.js`: (1) baixa a rota `confirmation` assim que a página carrega; (2) se mesmo assim der erro de chunk indo para a confirmação, manda para o `payment_link` https do próprio pedido (Pix/boleto PagHiper) ou, sem link (cartão), recarrega uma vez já na confirmação (trava em `sessionStorage`, sem loop). Evento `pe_chunk_fallback` no dataLayer mede quantas vezes a rede de segurança agiu; nesse caso o Purchase da confirmação não dispara (não é disparado na mão para não duplicar).
- Testes: `tests/pix-confirmacao.test.cjs`; build local + Playwright com o `@checkout.json` interceptado (nenhum pedido real): normal, deploy depois de abrir o pagamento, pré-carregamento falho (Pix → PagHiper), cartão (recarga única).
- Rollback: `git revert` do merge (um arquivo de código + teste + esta nota) e novo deploy (~3 min). Sem chave.

### 18/11/2026 — SSR: sobreviver à falha na carga dos dados da loja (suporte E-Com Plus)

- **Por quê:** em 17/11/2026 todas as páginas de produto, categoria e institucionais ficaram em 404 (home, busca e checkout abriam). A função `ssr` carrega os dados da loja (loja, categorias, grades, itens da busca) uma vez por instância; se essa carga falha, a instância responde 404 para tudo até ser trocada. Voltou com a reexecução do deploy `44107038578`. Mesma falha da loja Disfoil (ecomplus-stores/disfoil#66).
- **O que muda:** `.functions/index.js` envolve o carregador de dados do renderer: tenta até 3 vezes (espera de 1 s e 2 s); se continuar falhando, usa o `.ecom.json` gerado no build e copiado pelo predeploy; se nem isso houver, encerra o processo em 3 s para a plataforma subir outra instância. Nada muda no site quando a carga funciona. Na prática, com o snapshot no pacote (conferido na evidência do deploy `44107038578`), a sequência é uma tentativa na API e, a partir da segunda, o próprio renderer já lê o snapshot (`STORE_DATA_FROM_CACHE` é ligado no primeiro acesso): a instância segue com os dados do último deploy até ser trocada. Se uma atualização do renderer mudar o caminho interno, o wrapper só registra o erro e a função segue como antes.
- **Validação local (Node 22, dependências do lock):** `tests/ssr-store-data.test.cjs` (5 testes). Função real com API respondendo erro na subida: código anterior 404 em tudo (103 bytes, igual à produção); código novo 200 em `/search` e `/index` com o snapshot, ou processo encerrado sem snapshot. Com API normal: produto, categoria, `/search` e `/index` em 200, `/~reverse-proxy/` segue 404.
- **Limite:** com a API fora e usando o snapshot, páginas que consultam a API a cada acesso (produto, categoria) continuam falhando até a API voltar; o snapshot evita que a instância fique presa depois disso. Não testado no Cloud Functions antes do deploy.
- **Desfazer:** `git revert` do commit desta entrega e push no `master` (novo build/deploy de Hosting + SSR). O teste novo sai junto no revert.

### 12/11/2026 — Pixel próprio: carrinho, WhatsApp e etapas do checkout (PREPARADO, não publicado)

- Plano `ccos-ratos/.claude/plans/plano-pixel-proprio-v2.md`, fase 3. Nada visual muda. O pixel (`window.pimi.track`) passa a receber `view_cart` (rota do carrinho), `remove_from_cart` (`ecomCart.on('removeItem')`, fora de `#/confirmation`), `whatsapp_click` (clique em link de WhatsApp; o link nunca é enviado) e `checkout_step` dados/entrega/pagamento.
- Código: ponte do pixel em `content/code.json` → `html_body`; etapas em `template/public/assets/pe-checkout-enhancements.dfadb4c59f4d.js` (função `avisarPixel`, chamada depois do GA4, em `try` próprio, espera o pixel por até 8 s). **O helper antigo `…27a9b0b1a9f9.js` fica no repositório**: HTML em cache e PWA ainda pedem ele.
- O `sw.js` só muda neste PR por causa do hash novo do helper; mudança só no `html_body` não atualiza a PWA.
- Fora desta entrega: cálculo de frete (`shipping_quote`) e cupom (`coupon_apply`), sem gancho limpo.
- Publicar: ninguém salva "Código" no painel da E-Com Plus até o deploy terminar; `git fetch` antes do merge. Depois da primeira compra real, conferir se `remove_from_cart` não dispara sozinho no fim do pedido.
- Desfazer: reverter o commit do PR **mantendo o helper novo no repositório** (mesmo procedimento de `docs/ENTREGA-JAVASCRIPT-CHECKOUT.md`). Os eventos param de chegar e nada mais muda.

### 02/11/2026 — PDP nova: escada de pacotes, parcelas/Pix, prazo 12h e 3 colunas (atrás de chave, DESLIGADA)

- Ficha 59 do ccos-ratos. Escada em cartões no lugar dos chips "Pacote c/ N" (mesmos degraus e descontos de `window.productKitCtas`), caixa de compra à direita (total, parcelas e Pix lidos de `list_payments`, botões, prazo "Pague até 12h e postamos hoje" via `window.peDeliveryDate.postaHoje()`, CEP, frete grátis SP, troca, Pagar.me, WhatsApp), caixa de benefícios (`serve_para`/`material`/`cuidado`, some sem dado) e 3 colunas a partir de 992 px.
- **Chave:** `template/public/pe-pdp-nova.json` (`enabled`, hoje `false`). `?pdp=nova` mostra a nova, `?pdp=antiga` força a de antes (vale na aba). Desligada, a página é a de hoje: o código antigo continua em `TheProduct.html` (`v-else-if="!pdpNova"`).
- Código: `pdp-escada.js` (contas), `pdp-nova.js` (chave e colunas), `components/PePdpTotals.vue`, `scss/custom-css/_pdp-nova.scss`; testes em `tests/pdp-escada.test.cjs`.
- Desfazer: pôr `enabled` em `false` e push no `master`, ou reverter o merge do PR.

### 18/10/2026 — Filtro "Tipo" no topo dos filtros laterais (PR #92, publicada)

- A ordem dos filtros da categoria vem da busca; não há opção no painel. `SearchEngine.js` (`updateFilters`) passa a pôr no início o filtro de especificação cujo nome ou id começa com "Tipo". Outras categorias e filtros inalterados.
- Não validado em tela (sem acesso à loja pela nuvem): conferir em uma categoria com filtros, página recarregada à força. Se a grade tiver outro nome, a regra precisa dele. Desfazer: reverter o commit no `master`.

### 15/10/2026 — Velocidade 5: cache das fontes versionadas (PUBLICADA em 16/10)

- **Correção de registro (16/10):** esta entrega foi para o `master` direto (commits `5c0759f5` e `4c9f7180`, sem PR) e publicada pela execução Actions `38844354322` (run 8150, sucesso, 16/10 03:12 UTC). As linhas abaixo foram escritas antes disso e dizem "sem publicação"; valem como descrição do que foi preparado, não do estado. Conferência pública (headers das 3 fontes) ainda não registrada.

- Regras exatas para os três WOFF2 Quicksand com hash: de um dia/600 s compartilhado para um ano/immutable. Imagens CMS, HTML, configurações e cache de JS/CSS preservados. Base `704463e8`, aplicação `5c0759f5`; entregas 4 e 2B continuam suspensas e fora desta branch.
- 127 testes e build/SSR aprovados. Fonte real e cache HTTP/PWA/offline/rollback validados em laboratório; menor revalidação após idade simulada, sem ganho público de LCP declarado. Fontes/CSS/JS/worker preservados; diferenças geradas de home/sitemap delimitadas.
- Revert real testado com 124 testes, novo build/SSR e headers anteriores. Três quantidades comerciais mudaram entre os builds e foram confirmadas na API pública; não foram normalizadas. Rollback exige novo deploy e não expira respostas já armazenadas por um ano.
- Advisor deu parecer final favorável à preparação/PR draft, sem merge/deploy. Limites, validação e comandos: `docs/ENTREGA-CACHE-FONTES.md`. Publicação depende da revisão concreta de Rafael e do fluxo habitual.

### 14/10/2026 — Velocidade 3: Quicksand local (publicada)

- Mesmos binários, família, nove faces e pesos da fonte atual, com licença/proveniência; elimina a importação tardia de Quicksand e pré-carrega somente Latin.
- 124 testes, build/SSR, menu/busca, produto/carrinho/entrada do checkout, comparação tipográfica e PWA/rollback passaram. Em seis pares locais com processo/perfil novo por run, LCP mediano 514 → 358 ms; resultado de laboratório, ainda sem confirmação pública. CLS mediano 0,07218 → 0,07340, sem afirmar ganho de CLS.
- 2b permanece fora desta entrega/produção. Publicada pelo PR #90, merge `e78a30cc`, Actions `38592708589`; os arquivos/fontes foram conferidos na loja pública. O novo trabalho de cache parte dessa publicação, sem ganho de LCP público confirmado. Reversão testada retendo fontes, licença e proveniência; exige novo build/deploy Hosting + SSR. Detalhes/limites: `docs/ENTREGA-FONTES.md`.

### 14/10/2026 — Velocidade 2a: ajustes de checkout por rota (publicada)

- Textos de identificação, ordem Pix/boleto/cartão e eventos das etapas saem do head global para um helper versionado carregado apenas no app. Datas de entrega, frete grátis e cupons continuam compartilhados com o catálogo/carrinho.
- O worker recebe um marcador determinístico para atualizar o HTML precacheado da PWA quando esse head/helper mudar. Bundles/chunks existentes e políticas de cache permanecem iguais.
- Validação local: 124 testes, build/SSR, menu/busca desktop e celular, produto/carrinho/entrada do checkout, fixture de etapas e transição PWA/rollback passaram. Primeiro app ganha uma requisição e +371 B gzip / +272 B Brotli; home reduz 802 B gzip / 888 B Brotli. Ainda não há ganho de velocidade pública confirmado.
- Publicada pelo PR #89: merge `deed7fd2`, Actions `38546529280` concluído, Hosting `c9387863ac4b4db2`, SSR `634`. Rollback: reverter somente esta entrega **retendo o helper novo** para páginas/abas em cache; exige novo build e deploy Hosting + SSR. Procedimento e limites: `docs/ENTREGA-JAVASCRIPT-CHECKOUT.md`.

### 13/10/2026 — Banner da home 1920×400 inteiro no computador e 20 px a menos antes de "Categorias"

- A arte do banner já estava em 1920×400, mas a caixa do computador era fixa em 283 px e cortava o título e o botão. Agora a altura segue a proporção da arte (`--pe-banner-ratio`), com teto de 400 px: 300 px em 1440 px de tela, 400 px a partir de 1920 px (`_personalized-boxes.scss`).
- Espaço entre a fileira de quadros e o título "Categorias" no computador: de 40 para 20 px de margem (`.pe-boxes`, a partir de 992 px).
- Celular não muda (medido: banner 134 px e espaço de 46 px antes e depois). Sem mudança no painel (CMS).
- Desfazer: voltar `height: 283px !important` no bloco `min-width: 992px` do banner e `margin-bottom: 40px` em `.pe-boxes`.

### 13/10/2026 — Correção: painel não abria depois da ordenação agrupada

- Depois do PR 83 o painel mostrava "Error loading the CMS configuration ... fields names must be unique". Causa: o painel junta a configuração do tema com a da loja por posição (lodash.merge) e a lista "Ordem dos grupos" estava no meio dos campos da Estante, o que deslocou os nomes e repetiu "autoplay".
- Correção: "Ordem dos grupos" agora é o último campo da Estante (`template/js/cms/sections.js`). O que o Rafael vê não muda (ordenação com as duas opções novas e a lista de grupos).
- Teste novo (`tests/grouped-sort.test.cjs`) roda o mesmo merge por posição e confere nomes únicos. Também conferido com o config real do tema empacotado: 0 duplicados nos 6 pontos que quebravam.

### 12/10/2026 — Ordenação agrupada: Estante de produtos e lista da categoria (nada usa ainda)

- Duas opções novas em "Ordenação" da Estante de produtos: **Agrupar por subcategoria** e **Agrupar por tag**, com a lista "Ordem dos grupos". Produtos do mesmo grupo ficam juntos; dentro do grupo, mais vendidos; produto sem grupo vai para o fim.
- As ordenações atuais seguem iguais e nenhum conteúdo foi trocado: nada muda no site até alguém escolher a opção nova no painel.
- Também na lista da página de categoria (filtros e páginas): "Agrupar por subcategoria" em Ordenação padrão, feito no servidor de busca para a categoria inteira, com volta automática para "Mais vendidos" se o servidor recusar. Vale para todas as categorias de uma vez; categoria sem subcategorias fica em "Mais vendidos".
- Estante de produtos: home e página de Produtos. Vitrine dinâmica e Multi estante não ganham a opção.
- Detalhes, regras e limites: `docs/ORDENACAO-AGRUPADA.md`. Testes: `node --test tests/*.test.cjs`.

### 12/10/2026 — Etiqueta "Nº mais vendido" (ligada em 12/10, ranking do PIMI)

- Etiqueta pequena no card e na página do produto, de 1º a 5º mais vendido, lida de `/pe-best-sellers.json`. O arquivo entra `"enabled": false` e vazio: nada muda no site até alguém ligar e preencher o ranking.
- Ranking velho (mais de 3 dias sem atualizar), falha de rede ou JSON quebrado: a etiqueta não aparece.
- Fase 1 (só site): o arquivo passa a apontar (`source`) para o ranking calculado pelo PIMI (`reviews.pietroembalagens.com.br/api/codex/mais-vendidos/ranking`). Continua `"enabled": false`; só aparece etiqueta depois que o PIMI for publicado e o arquivo for ligado.
- **Ligada em 12/10/2026** (`"enabled": true`) a pedido do Rafael: 9 etiquetas na primeira leitura do ranking. Desligar: `"enabled": false` no mesmo arquivo.
- Detalhes, formato do arquivo e como desligar: `docs/MAIS-VENDIDO.md`. Testes: `node --test tests/best-sellers.test.cjs`.

### 03/10/2026 — Frete grátis v2 e teste sem minicart (no ar)

- **Frete v2** (`"ui": "v2"` em `pe-freight-config.json`): novo visual do bloco de frete grátis no minicart e no carrinho, datas "Chega até DD/MM (dia)", sugestões ordenadas pelo menor acréscimo. A v1 continua no código atrás da flag. Backup `backup/antes-frete-v2-20261003` (`176a9439`). Detalhes: `docs/FRETE-SUGESTOES.md`, seção "v2 (UI)".
- **Teste sem minicart** (`"minicart": false` em `pe-cart-config.json`): o ícone do carrinho vai direto à página do carrinho e, ao adicionar produto, aparece um aviso com "Ver carrinho". Detalhes: `docs/TESTE-SEM-MINICART.md`.
- Rollback: voltar `ui` para `v1` e/ou `minicart` para `true`, commit e push no `master`.

### 27/09/2026 — Sugestões de frete grátis: resposta imediata e destaque

- Bloco "Que tal aproveitar o frete?" demorava vários segundos: buscava produto por produto em lotes sequenciais e só exibia depois de simular o frete de até 3 opções.
- Agora exibe progressivamente (item do carrinho → relacionados → confirmações de frete), busca catálogo em paralelo e guarda a última resposta em `sessionStorage` por 10 min, compartilhada entre minicart e página do carrinho.
- Cabeçalho passa a dizer quanto falta para o **frete grátis**, com barra de progresso; card confirmado mostra "Frete grátis confirmado".
- Arquivos: `template/js/custom-js/freight/service.js`, `freight/runtime.js`, `components/FreightSuggestions.vue`, `tests/freight.test.cjs`, `docs/FRETE-SUGESTOES.md`.
- Validação: `node --test tests/freight.test.cjs` (22 testes) e build do storefront.

### 06/09/2026 — PDP: apresentação das informações de frete

- Oculta a linha de prazo de produção na PDP.
- Exibe o aviso de frete grátis por quantidade depois de “Prazo contado a partir da aprovação do pagamento.”
- CSS restrito a `#product`, em `content/code.json` (`html_head`). Mantém o cálculo de frete e os dados de produção.
- Validação: prévia com estrutura e estilos atuais em desktop e celular; JSON válido e `git diff --check` sem erros.
- Backup anterior à alteração: branch `backup/pdp-frete-20260906`, commit `7a0c80f5162b5ffabbd902bfd844b42a8ab5381c`.

---

### 29/03/2026 — SEO: Meta descriptions + Textos de categoria + FAQs

**O que foi feito:** Aplicadas meta descriptions, textos descritivos e FAQs (4 perguntas cada) em 20 categorias principais via API da E-com.plus.

**Categorias atualizadas:**

| # | Categoria | Slug |
|---|-----------|------|
| 1 | Caixas P/ Doces | `/caixas-embalagens-para-doces-e-brigadeiro` |
| 2 | Páscoa 2026 | `/pascoa` |
| 3 | Forminha para doces | `/forminhas-para-doces` |
| 4 | Formas BWB | `/formas-para-chocolate` |
| 5 | Caixa de Acetato | `/caixa-de-acetato` |
| 6 | Confeitaria | `/confeitaria` |
| 7 | Caixa para Doces (principal) | `/caixas-para-doces-e-brigadeiro` |
| 8 | Caixas P/ Biscoitos | `/embalagem-para-biscoitos` |
| 9 | Caixas P/ Brownie | `/embalagem-para-brownies` |
| 10 | Caixas P/ Macarons | `/embalagens-para-macarons` |
| 11 | Transporte e Delivery | `/embalagem-para-transporte-delivery-doces-macarons` |
| 12 | Caixas para Bolo | `/caixas-para-bolos` |
| 13 | Caixas com Berço | `/caixas-com-berco` |
| 14 | Tampa com Visor | `/caixa-com-visor-para-doces-brigadeiros` |
| 15 | Corantes | `/corantes` |
| 16 | Sacolas | `/sacola-kraft-branca` |
| 17 | Caixa para Ovo de Colher | `/ovo-de-colher` |
| 18 | Super Kits | `/super-kits-caixas-para-doces` |
| 19 | Saquinhos Transparentes | `/saquinho-transparente-pietro-embalagens` |
| 20 | Fitas de Cetim | `/fita-de-cetim` |

**Impacto esperado:** Melhora de indexação e CTR no Google em 4–8 semanas.

**Método:** API REST E-com.plus (`PATCH /v1/categories/{id}.json`) — campos `meta_description` e `body_html`.

---

## 🗺️ Estrutura do Repositório

| Pasta/Arquivo | Descrição |
|---|---|
| `content/*.json` | Configurações do site: menu, header, footer, home, settings |
| `content/pages/` | Páginas institucionais (sobre, frete, contato, etc.) |
| `content/posts/` | Posts do blog (SEO/conteúdo) |
| `content/widgets/` | Integrações externas (Analytics, Pixel, etc.) |
| `template/scss/` | CSS personalizado (visual, cores, fontes) |
| `template/js/` | JavaScript customizado |
| `template/pages/` | Templates EJS das páginas |

---

## 🔄 Fluxo de Trabalho

```
Rafael pede alteração
       ↓
Assistente prepara e mostra o diff
       ↓
Rafael aprova
       ↓
Commit + push no master
       ↓
GitHub Actions faz deploy automático
       ↓
Mudança no ar em ~5 minutos
```

---

### 29/03/2026 — Checkout: botão de valor mínimo estilizado

**O que foi feito:** O aviso de valor mínimo para finalizar compra ("Necessário inserir R$ X,XX para finalizar compra") foi transformado de texto simples em um botão estilizado no padrão Pietro Embalagens.

**Arquivo alterado:** `template/js/custom-js/html/PaymentMethods.html`

**Estilo aplicado:** Botão arredondado (border-radius: 50px), laranja `#FD8043`, texto branco, fonte Quicksand bold, ícone de carrinho (Font Awesome), centralizado, desabilitado (não clicável).

**Commit:** `feat(checkout): transforma aviso de valor mínimo em botão estilizado Pietro`

---

Como editar valor minimo pedido:
Vá no campo de pesquisa dentro de código e digite paymentmethod.js
altere as linhas 46 e 112

---


## 📌 Próximos Passos Sugeridos

- [ ] Textos descritivos nos produtos mais vendidos
- [ ] Estratégia de blog/conteúdo para SEO de cauda longa
- [ ] Estratégia de reativação de clientes (email/WhatsApp)
- [ ] Card com QR code nos pedidos dos marketplaces para converter cliente para site próprio
