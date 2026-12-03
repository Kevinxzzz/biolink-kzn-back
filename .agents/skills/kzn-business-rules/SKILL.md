---
name: kzn-business-rules
description: >-
  Índice operacional das regras de negócio do projeto KZN e mapa de dependências
  entre domínios. Use sempre que uma tarefa criar, alterar ou depender de regras de
  negócio (multi-tenancy, auth, influenciadores, links, categorias, cliques, rotação
  ou dashboard), carregando apenas o arquivo específico em ./references/.
---

# KZN — Regras de Negócio (Índice e Dependências)

## 1. Como Ler Esta Skill (Economia de Tokens)

**Não carregue todos os arquivos de `./references/` de uma vez.** Abra apenas o(s) documento(s) do domínio afetado pela tarefa.

| Domínio | Arquivo de Referência | Quando Carregar |
|---|---|---|
| **Multi-tenancy, Empresas, Auth, Roles e Convites** | [multi-tenancy-and-auth.md](./references/multi-tenancy-and-auth.md) | Login, cadastro de empresa, JWT/cookies, `OWNER`/`ADMIN`, convites |
| **Influenciadores e Página Pública `/[slug]`** | [influencers.md](./references/influencers.md) | CRUD de influenciadores, `slug`, `personalUrl`, `counterEntries`, página pública, contabilização de acessos (`kzn_influencer_visitor_id`) |
| **Links e Categorias** | [links-and-categories.md](./references/links-and-categories.md) | CRUD de categorias/links, ordenação, ativação manual, `inRotationPool`, eFootball |
| **Contabilização e Deduplicação de Cliques** | [click-tracking-and-dedup.md](./references/click-tracking-and-dedup.md) | Redirect público `/links/redirect/:categoryId`, `kzn_visitor_id`, exclusão de autenticados |
| **Rotação Automática e Agendamentos** | [link-rotation-and-schedules.md](./references/link-rotation-and-schedules.md) | `MANUAL`, `LIMITCLICKS`, `TIMER`, `SCHEDULE` e `urlSchedule` |
| **Dashboard e Estatísticas** | [dashboard-and-analytics.md](./references/dashboard-and-analytics.md) | `GET /dashboard`, granularidade `dia`/`mes`/`ano`, rankings e gráficos |

---

## 2. Legenda Obrigatória de Classificação

Todo comportamento documentado nas referências usa os marcadores abaixo:

- `[REGRA CONFIRMADA]` — Regra de negócio consolidada entre backend, frontend e/ou testes.
- `[COMPORTAMENTO NO CÓDIGO]` — Comportamento real observado na implementação atual, mas sem confirmação explícita de ser regra definitiva.
- `[DECISÃO ARQUITETURAL]` — Escolha técnica estrutural adotada pelo projeto.
- `[SUGESTÃO DE MELHORIA]` — Oportunidade de melhoria observada durante a análise (não implementar sem plano aprovado).
- `[PRECISA DE VALIDAÇÃO]` — Lacuna, divergência ou stub identificado no código que precisa de confirmação antes de alterações sensíveis.

---

## 3. Mapa de Dependências Críticas Entre Domínios

Antes de alterar um módulo, verifique o efeito cascata:

1. **Multi-tenancy (`extractDomain` + `Application` + `enterpriseId`)** → impacta **todos os módulos**.
2. **`auth` (`kzn_auth_token` + `resolveUserAuth` via `isAuthenticatedByCookie`)** → impacta diretamente a **exclusão de métricas** em `links.controller.ts:redirect` (clique dos grupos) e `influencer.controller.ts:getPublicBySlug` (acesso ao influenciador): usuário autenticado não é contabilizado.
3. **`links.service.ts` (`processClickAndRedirect` / `activateLink`)** → acoplado a **cliques no Redis**, **deduplicação por cookie (`kzn_visitor_id`)**, **rotação `LIMITCLICKS`** e **consolidação diária** nas tabelas `*CountDailyClicks`. Não contabiliza influenciadores.
4. **`getTodayBRTReferenceDate()` (`src/shared/utils/dateUtils.ts`)** → fonte única de `referenceDate` compartilhada por **`links.service.ts`**, **`cronIncrement.service.ts`**, **`cronTemporalRotation.service.ts`** e **`dashboard.service.ts`**.
5. **`category` (`categoryRotation`)** → define o comportamento de `processClickAndRedirect` (`LIMITCLICKS`) e dos crons (`TIMER` e `SCHEDULE`).
6. **`influencer` (`slug`)** → conecta página pública `/[slug]` (`biolink-kzn-front`) → `GET /influencers/public/:slug` (deduplicação por `kzn_influencer_visitor_id`) → `influencer_clicks` (Redis) → `cronIncrement` → `dashboard`. O `CategorySelectionModal` → `/links/redirect/:categoryId` alimenta apenas a métrica dos grupos (independente).
