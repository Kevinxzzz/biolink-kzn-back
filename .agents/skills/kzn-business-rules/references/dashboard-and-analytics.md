---
title: Dashboard e Estatísticas
---

# Dashboard e Estatísticas

## 1. Objetivo da Funcionalidade
Fornecer visão analítica por empresa dos cliques totais, cliques de hoje, evolução temporal (geral e comparativo por influenciador), rankings Top 5 (links e influenciadores) e status dos links, combinando histórico consolidado do PostgreSQL com cliques em tempo real ainda pendentes no Redis.

## 2. Conceitos Envolvidos
- **Filtros de período (`period`)**: `"dia"` (Hoje / referência recente), `"mes"` (Este mês) e `"ano"` (Este ano).
- **Filtros dimensionais (mutuamente exclusivos)**: `linkId` (UUID) ou `influencerId` (UUID).
- **`referenceDate` BRT**: data de referência gerada por `getTodayBRTReferenceDate()` (`YYYY-MM-DDT00:00:00.000Z` no fuso `America/Sao_Paulo`), alinhada ao tipo `@db.Date` do PostgreSQL.
- **Séries retornadas**: `evolution` (série única para aba *Geral*) e `influencerEvolution` (múltiplas séries por nome de influenciador para aba *Influenciadores*).

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** Filtros simultâneos `linkId` e `influencerId` são inválidos e bloqueados pelo schema Zod com HTTP `400`.
- **[REGRA CONFIRMADA]** Cálculo de `startDate` em UTC a partir de `today = getTodayBRTReferenceDate()` (`dashboard.service.ts`):
  - `"dia"`: `startDate.setUTCDate(today.getUTCDate() - 1)` (inclui ontem e hoje para comparação/evolução diária).
  - `"mes"`: `startDate.setUTCDate(1)` (dia 1 do mês atual até hoje).
  - `"ano"`: `startDate.setUTCMonth(0, 1)` (01/01 do ano atual até hoje).
- **[REGRA CONFIRMADA]** **Origem dos dados (PG + Redis):**
  - **Visão geral (sem `linkId` e sem `influencerId`)**: soma PostgreSQL (`enterpriseCountDailyClicks`) + todas as chaves Redis `clicks:${enterpriseId}:*` (via `SCAN` + `MGET`).
  - **Filtro por `influencerId`**: valida que o influenciador pertence à empresa e soma PostgreSQL (`influencerCountDailyClicks`) + chave Redis `influencer_clicks:${enterpriseId}:${influencerId}`.
  - **Filtro por `linkId`**: lê **exclusivamente PostgreSQL (`urlCountDailyClicks`)** e **nunca lê Redis** (`redisPendingClicks = 0`), pois a chave Redis é por categoria e só é atribuída a um link após consolidação/rotação.
- **[REGRA CONFIRMADA]** **Granularidade de `evolution` e `influencerEvolution`:**
  - `"dia"` e `"mes"`: granularidade **diária** com chaves `"YYYY-MM-DD"`.
  - `"ano"`: granularidade **mensal** com chaves `"YYYY-MM"` em ordem cronológica de janeiro (`01`) até o mês atual, preenchendo com `0` os meses sem registros e somando todos os dias de cada mês (incluindo os cliques pendentes do Redis no mês atual).
  - Em `influencerEvolution`, cada influenciador alvo mantém sua própria chave (`record[inf.name]`), preenchida com `0` nos meses sem cliques quando `period === "ano"`.
- **[REGRA CONFIRMADA]** **`influencerEvolution` respeita `influencerId`, mas ignora `linkId`.**
- **[REGRA CONFIRMADA]** **Rankings (`topLinks` e `topInfluencers`)** retornam até **5** itens ordenados por cliques decrescentes no período (`startDate`), sempre ignorando `linkId` e `influencerId`:
  - `topLinks`: agregado somente no PostgreSQL (`urlCountDailyClicks.groupBy`).
  - `topInfluencers`: soma `influencerCountDailyClicks` + pendentes do Redis (`influencer_clicks`) se `today >= startDate`.
- **[REGRA CONFIRMADA]** `allLinks` retorna todos os links da empresa (ativos e inativos) ordenados alfabeticamente por `title`, com `{ id, title, url, active, category: { name } }`.
- **[REGRA CONFIRMADA]** O frontend (`dashboardService.ts` e `DashboardCharts.tsx`) possui campo visual `previousPeriodClicks` sempre fixado em `0`, pois o backend ainda não calcula série comparativa do período anterior. Depende da filtragem.
- **[REGRA CONFIRMADA]** `dashboardRouter` aplica `authenticate` e hasRole para ter uma seguraça a mais e permitir apenas para usuários com role ADMIN e OWNER.

## 4. Comportamentos Esperados
- **Frontend (`dashboard/page.tsx` + `DashboardHeader.tsx` + `DashboardCharts.tsx`)**:
  - `useDashboard(period, linkId, influencerId)` usa `refetchOnMount: "always"` e `queryKey: ["dashboard", period, linkId, influencerId]`.
  - Selecionar `"Filtrar por Influenciador"` muda automaticamente a aba do gráfico para `"influencer"`.
  - `DashboardCharts` usa `LineChart` (Recharts) com `<XAxis dataKey="date" />`, exibindo diretamente os strings `"YYYY-MM-DD"` (em `"dia"`/`"mes"`) ou `"YYYY-MM"` (em `"ano"`).

## 5. Exceções
- `period` fora de `"dia" | "mes" | "ano"`, UUID inválido ou envio simultâneo de `linkId` e `influencerId`: HTTP `400`.
- `influencerId` de outra empresa: retorna `pgPeriodClicks = 0` e `rawEvolution = []` em `evolution`.

## 6. Restrições
- Nunca usar `setDate` / `setMonth` locais em objetos `Date` retornados por `getTodayBRTReferenceDate()` (pois são meia-noite UTC e sofrem deslocamento de -3h em servidores BRT); usar exclusivamente métodos `setUTC*` / `getUTC*`.
- Preservar o formato de `date` (`"YYYY-MM-DD"` para `dia`/`mes` e `"YYYY-MM"` para `ano`) e os nomes dos campos JSON consumidos por `biolink-kzn-front/src/service/dashboardService.ts`.

## 7. Relacionamentos com Outras Funcionalidades
- **Cliques e Crons**: depende de `cronIncrement`, `activateLink` e `cronTemporalRotation` gravarem `enterpriseCountDailyClicks`, `urlCountDailyClicks` e `influencerCountDailyClicks` com `getTodayBRTReferenceDate()`.
- **Isolamento multi-tenant**: todas as queries e o padrão `SCAN` do Redis (`clicks:${enterpriseId}:*`) são estritamente filtrados por `enterpriseId`.

## 8. Fluxo de Execução (E2E)
1. Usuário abre `/dashboard` ou muda filtros (`period`, `linkId`, `influencerId`).
2. `useDashboard` chama `dashboardService.getAnalytics` → `GET /dashboard?...`.
3. `dashboard.controller.ts` valida query via `getDashboardSchema` e chama `getDashboardService(enterpriseId, filters)`.
4. Service calcula `today` (BRT) e `startDate` (UTC), consulta PG + Redis, agrega séries (`evolution` e `influencerEvolution`) conforme `period`, calcula `topLinks`/`topInfluencers` e retorna payload.
5. `dashboardService.ts` no frontend adapta `status` → `overview` e `evolution` → `chartData`, alimentando `StatCard`, `DashboardCharts` e `DashboardWidgets`.

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/dashboard/{dashboard.router,dashboard.controller,dashboard.service,dashboard.spec}.ts`
  - `src/shared/zod/dashboard.zod.ts`, `src/shared/types/dashboard.type.ts`, `src/shared/utils/dateUtils.ts`
- **Frontend (`biolink-kzn-front`):**
  - `src/app/(dashboard)/dashboard/page.tsx`
  - `src/components/ComponentsPage/dashboardOverviewPage/{DashboardHeader,DashboardCharts,DashboardWidgets}.tsx`
  - `src/hooks/dashboard/useDashboard.ts`, `src/service/dashboardService.ts`, `src/types/analyticsType.ts`

## 10. Endpoints Relacionados
- `GET /dashboard?period=dia|mes|ano&linkId=<uuid>&influencerId=<uuid>`

## 11. Models e Relacionamentos Envolvidos
- `enterpriseCountDailyClicks`, `urlCountDailyClicks`, `influencerCountDailyClicks`
- `enterpriseUrl`, `enterpriseCategory`, `influencer`

## 12. Testes Existentes
- `src/modules/dashboard/dashboard.spec.ts` (integração real com PostgreSQL + Redis cobrindo Zod, PG+Redis, isolamento de tenant, `linkId`, `influencerId`, granularidade de `"mes"` e agregação mensal de `"ano"` em `evolution` e `influencerEvolution`).

## 13. Cuidados ao Realizar Alterações
- Ao alterar filtros ou agregações, preservar exatamente o comportamento de `"dia"` e `"mes"` e garantir que `redisPendingClicks` seja somado **uma única vez** na chave do dia/mês atual apenas quando `today >= startDate`.
- Nos testes de integração de `dashboard.spec.ts`, limpar apenas dados das enterprises de teste no `beforeEach` para não destruir registros locais de desenvolvimento.
