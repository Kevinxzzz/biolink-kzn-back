---
title: Contabilização e Deduplicação de Cliques
---

# Contabilização e Deduplicação de Cliques

## 1. Objetivo da Funcionalidade
Redirecionar visitantes públicos da página da empresa (ou página `/[slug]` do influenciador) para o link ativo da categoria escolhida, contabilizando cliques únicos por visitante/categoria no Redis (com posterior consolidação no PostgreSQL) sem contar acessos de usuários logados (autenticados).

> **Importante:** este fluxo contabiliza **apenas os cliques/redirecionamentos dos grupos (categorias)**. Os acessos aos influenciadores são uma métrica independente, contabilizada na visita à página pública `/[slug]` — ver [influencers.md](./influencers.md).

## 2. Conceitos Envolvidos
- **`GET /links/redirect/:categoryId`**: endpoint público de entrada de tráfego. O parâmetro `?influencer=<slug>` ainda é aceito por compatibilidade, mas é **ignorado**.
- **`kzn_auth_token`**: cookie `HttpOnly` de sessão administrativa usado para identificar usuários logados durante navegações diretas.
- **`kzn_visitor_id`**: cookie `HttpOnly` persistente (1 ano) com payload Base64 `{ id: uuid, categories: Record<categoryId, timestampMs> }`.
- **Contador Redis**: `clicks:${enterpriseId}:${categoryId}` (o redirect **não** toca `influencer_clicks:*`).

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** **Usuários autenticados nunca geram clique:** se a requisição trouxer um cookie `kzn_auth_token` válido (`isAuthenticatedByCookie` → `resolveUserAuth`), `shouldCountClick = false`, o cookie `kzn_visitor_id` não é lido nem gravado, e o usuário é redirecionado diretamente para o link ativo.
- **[REGRA CONFIRMADA]** Se `kzn_auth_token` estiver ausente, inválido ou expirado, o acesso é tratado silenciosamente como visitante comum (nunca retorna 401 no redirect público).
- **[REGRA CONFIRMADA]** **Deduplicação de 30 dias por categoria:** um visitante só contabiliza clique em uma `categoryId` se ainda não houver timestamp registrado para ela ou se o registro anterior tiver `>= 30 dias` (`30 * 24 * 60 * 60 * 1000` ms). Cliques repetidos dentro da janela de 30 dias redirecionam normalmente sem incrementar a categoria.
- **[REGRA CONFIRMADA]** **Limite de tamanho do cookie:** `visitorPayload.categories` armazena no máximo **20 categorias**; ao atingir 20, descarta a entrada com timestamp mais antigo antes de inserir a nova. Timestamps inválidos (`< 0`, `> now`, ou `>= 30 dias`) são limpos passivamente.
- **[REGRA CONFIRMADA]** **Migração de cookie legado:** `parseVisitorPayload` aceita UUID v4 puro antigo e o converte para `{ id: rawCookie, categories: {} }`.
- **[REGRA CONFIRMADA]** **O redirect não contabiliza o influenciador:** `processClickAndRedirect` não recebe `influencerSlug`, não consulta `influencer` e não incrementa `influencer_clicks:*`. A métrica de acessos do influenciador pertence exclusivamente à página pública (`GET /influencers/public/:slug`), evitando dupla contagem quando o visitante da página clica em um grupo.
- **[REGRA CONFIRMADA]** **Independência das cookies:** o redirect lê e grava apenas `kzn_visitor_id`; a cookie `kzn_influencer_visitor_id` (deduplicação dos influenciadores) nunca é lida nem alterada por este fluxo.
- **[DECISÃO ARQUITETURAL]** Concorrência simultânea do **mesmo visitante antes de o cookie atualizado ser gravado** contabiliza múltiplos cliques, pois não há trava `SET NX` por visitante no Redis (comportamento aceito e documentado em `src/tests/concurrency.integration.spec.ts`).
- **[COMPORTAMENTO NO CÓDIGO]** Na consolidação automática do cron (`cronIncrement.service.ts`), chaves `clicks:*:*` sem link ativo são mantidas no Redis para a próxima tentativa, enquanto chaves `influencer_clicks:*:*` cujo influenciador não existe mais na empresa são removidas (`redis.del`).

## 4. Comportamentos Esperados
- **`CategorySelectionModal` (`biolink-kzn-front`)**: ao selecionar uma categoria, bloqueia cliques duplicados em estado React (`selectedId`) e navega via `window.location.assign(linkService.getRedirectUrl(categoryId, influencerSlug))`. Limpa `selectedId` em `pageshow` e `visibilitychange` para evitar botão travado ao voltar no histórico do navegador (BFCache).
- **Resposta HTTP do redirect**: retorna `302 Found` para `result.url` e grava `Set-Cookie: kzn_visitor_id=...` somente se `updatedVisitorPayload` foi criado ou alterado.

## 5. Exceções
- `categoryId` inexistente: HTTP `404` ("Categoria não encontrada.").
- Categoria sem nenhum link `active: true`: HTTP `404` ("Nenhum link ativo encontrado para esta categoria.").

## 6. Restrições
- `kzn_visitor_id` possui `httpOnly: true`, `maxAge: 1 ano`, `path: "/"`, `sameSite: "none" + secure: true` em `production` e `sameSite: "lax" + secure: false` nos demais ambientes.
- Em produção cross-origin (`frontend` em domínio diferente da API), `kzn_auth_token` precisa ter sido emitido com `withCredentials: true` + `SameSite=None; Secure` para que a navegação direta do navegador envie o token ao backend.

## 7. Relacionamentos com Outras Funcionalidades
- **Rotação `LIMITCLICKS`**: acontece dentro da mesma chamada `processClickAndRedirect` quando `shouldActuallyCount === true`.
- **Cron de consolidação (`cronIncrement`)**: drena `clicks:*:*` (deste fluxo) e `influencer_clicks:*:*` (alimentado pela página pública do influenciador) do Redis para PostgreSQL a cada 20 minutos.
- **Acessos aos influenciadores**: métrica independente, contabilizada em `GET /influencers/public/:slug` (ver [influencers.md](./influencers.md)).
- **Dashboard**: soma cliques já consolidados no PostgreSQL com os pendentes atuais do Redis para o dia de hoje.

## 8. Fluxo de Execução (E2E)
1. Visitante acessa `/` ou `/<slug>` no frontend e abre `CategorySelectionModal`.
2. Clica na categoria → browser requisita `GET /links/redirect/:categoryId[?influencer=<slug>]` (o `?influencer` é ignorado pelo backend).
3. `links.controller.ts:redirect` chama `isAuthenticatedByCookie(req)` (lê `kzn_auth_token` + `resolveUserAuth`, silencioso); se usuário válido, passa `shouldCountClick: false`. Caso contrário, lê/cria `visitorPayload` de `kzn_visitor_id` e passa `shouldCountClick: true`.
4. `links.service.ts:processClickAndRedirect` valida categoria e janela de 30 dias em `visitorPayload.categories[categoryId]`.
5. Se já clicou nos últimos 30 dias ou é autenticado: busca `activeLink` e retorna URL sem tocar no Redis.
6. Se inédito: verifica rotação/incrementa `clicks` no Redis (Lua ou `INCR`), retorna URL + `updatedVisitorPayload`.
7. Controller define `kzn_visitor_id` (se atualizado) e responde `302` para `result.url`.
8. Worker `cronIncrement` (a cada 20 min) consolida Redis → `enterpriseUrl.countClicks`, `enterpriseCountDailyClicks` e `urlCountDailyClicks` usando `getTodayBRTReferenceDate()` (e, de forma independente, `influencer_clicks` → `influencer.counterEntries`/`influencerCountDailyClicks`).

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/links/{links.router,links.controller,links.service,links.spec}.ts`
  - `src/modules/cronIncrement/{cronIncrement.worker,cronIncrement.service,cronIncrement.spec}.ts`
  - `src/shared/utils/{cookie,domain,dateUtils}.ts`, `src/shared/middlewares/authenticate.ts` (`isAuthenticatedByCookie`, `resolveUserAuth`)
- **Frontend (`biolink-kzn-front`):**
  - `src/components/ComponentsPage/homePage/CategorySelectionModal/index.tsx`
  - `src/components/ui/PublicCategoryModal/index.tsx`
  - `src/service/linkService.ts` (`getRedirectUrl`)

## 10. Endpoints Relacionados
- `GET /links/redirect/:categoryId` (`?influencer=:slug` aceito e ignorado)

## 11. Models e Relacionamentos Envolvidos
- `enterpriseCategory`, `enterpriseUrl`, `categoryRotation`, `influencer`
- `enterpriseCountDailyClicks`, `urlCountDailyClicks`, `influencerCountDailyClicks` (alimentados na consolidação)

## 12. Testes Existentes
- `src/modules/links/links.spec.ts` (deduplicação, limpeza de expirados/limite 20, redirect não toca a métrica do influenciador)
- `src/tests/cookie.integration.spec.ts` (fluxo HTTP completo: sem cookie, com cookie, autenticado, token inválido, independência entre `kzn_visitor_id` e `kzn_influencer_visitor_id`)
- `src/shared/middlewares/middlewares.spec.ts` (`isAuthenticatedByCookie`)
- `src/tests/concurrency.integration.spec.ts` (concorrência cron vs redirect, crash simulation, múltiplos visitantes)
- `src/modules/cronIncrement/cronIncrement.spec.ts`

## 13. Cuidados ao Realizar Alterações
- Nunca confiar em `kzn_visitor_id` sem validar/sanitizar o payload (`parseVisitorPayload`), evitando injection ou timestamps no futuro.
- Em testes ou novos fluxos de redirect, nunca quebrar o contrato de não contar cliques de usuários autenticados (reutilize `isAuthenticatedByCookie`).
- Nunca reintroduzir incremento de `influencer_clicks` no redirect nem compartilhar estado entre `kzn_visitor_id` e `kzn_influencer_visitor_id` (as métricas de grupos e de influenciadores são independentes).
- Se alterar a composição das chaves Redis, atualizar simultaneamente `links.service.ts`, `cronIncrement.service.ts`, `cronTemporalRotation.service.ts` e `dashboard.service.ts`.
