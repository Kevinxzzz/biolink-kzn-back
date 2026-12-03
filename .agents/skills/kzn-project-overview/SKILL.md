---
name: kzn-project-overview
description: >-
  Visão geral do ecossistema KZN (backend e frontend), glossário de domínio e matriz
  de roteamento de Skills. Use como ponto de entrada em tarefas novas ou multifuncionais
  para identificar o conjunto mínimo de Skills aplicáveis sem desperdiçar tokens.
---

# KZN — Visão Geral do Ecossistema e Roteamento de Skills

## 1. Arquitetura Macro do Projeto

O KZN é uma plataforma multi-tenant de gestão de bio-links, rotacionamento inteligente de URLs, rastreamento de influenciadores e analytics, dividida em dois repositórios independentes:

| Camada | Repositório | Stack Principal |
|---|---|---|
| **Backend** | `biolink-back` | Express 5, TypeScript (`strict`), PostgreSQL 17, Prisma 7 (`@prisma/adapter-pg`), Redis 7 (`ioredis`), Zod 4, `node-cron`, Jest + Supertest |
| **Frontend** | `C:\Users\Kevin Maravilha\Documents\work\biolink-kzn\biolink-kzn-front` | Next.js 16.3 (App Router), React 19.2 + React Compiler, TanStack React Query 5, Axios, Recharts 3, `@dnd-kit`, SCSS Modules + CSS Variables |
| **Infra local** | `biolink-back/docker-compose.yml` | Containers `postgres:17` (`127.0.0.1:5432`) e `redis:7-alpine` (`127.0.0.1:6379`) |

Aplicações/tenants configuráveis por domínio em `src/shared/config/env.ts`: `KZN_URL`, `ALECIO_URL`, `IMPERIO_URL` (e opcionais `*_STAGE`).

---

## 2. Glossário Rápido do Domínio

- **`Application`**: Aplicação/domínio público (ex.: `kzngg.com`, `localhost`), vinculada 1:1 a uma `Enterprise`.
- **`Enterprise`**: Empresa (tenant) dona de usuários, categorias, links, influenciadores e métricas.
- **`User` / `Role`**: Usuário administrativo da empresa com papel `OWNER` (criado no cadastro da empresa) ou `ADMIN` (criado via `EnterpriseTokenInvite`).
- **`Influencer`**: Criador com `slug` único por empresa (`/[slug]`); seus acessos são contabilizados na visita à página pública (`GET /influencers/public/:slug`), independentemente dos cliques nos grupos.
- **`EnterpriseCategory`**: Segmento/categoria pública que agrupa links e possui exatamente 1 `CategoryRotation`.
- **`EnterpriseUrl`**: Link cadastrado em uma categoria; apenas 1 link por categoria fica `active: true` para receber redirecionamentos. `inRotationPool` define se participa da rotação automática/ativação manual.
- **`ToggleType`**: Modo de rotação da categoria: `MANUAL`, `LIMITCLICKS`, `TIMER`, `SCHEDULE`.
- **`UrlSchedule`**: Agendamento pontual (`dateTime`) para ativar um `EnterpriseUrl` específico.
- **`referenceDate` (BRT)**: Data normalizada em `00:00:00.000Z` correspondente ao dia atual em `America/Sao_Paulo` (`src/shared/utils/dateUtils.ts`), usada nas tabelas `*CountDailyClicks`.
- **`visitorPayload`**: JSON serializado em Base64 no cookie `kzn_visitor_id` (`{ id, categories: Record<categoryId, timestampMs> }`) para deduplicação de 30 dias dos cliques nos grupos.
- **`InfluencerVisitorCookiePayload`**: JSON serializado em Base64 no cookie exclusivo `kzn_influencer_visitor_id` (`{ id, influencers: Record<influencerId, timestampMs> }`) para deduplicação de 30 dias dos acessos aos influenciadores.

---

## 3. Matriz de Roteamento (Tarefa → Skills Mínimas)

**Regra de economia de tokens:** carregue **apenas** as Skills e arquivos `references/*.md` indicados para o escopo da tarefa.

| Tipo de Tarefa | Skills Obrigatórias | Referências de Negócio (`kzn-business-rules/references/`) |
|---|---|---|
| **Qualquer tarefa de código** | `kzn-development-workflow`, `kzn-coding-standards` | — |
| **Dashboard / Gráficos / Métricas** | `kzn-business-rules`, `kzn-database-and-prisma`, `kzn-redis-and-jobs`, `kzn-api-contracts`, `kzn-testing-and-tdd` | `dashboard-and-analytics.md` |
| **Redirect Público / Cliques / Deduplicação** | `kzn-business-rules`, `kzn-redis-and-jobs`, `kzn-security-and-permissions`, `kzn-testing-and-tdd` | `click-tracking-and-dedup.md` |
| **Rotação / Limite de Cliques / Timer / Schedules** | `kzn-business-rules`, `kzn-redis-and-jobs`, `kzn-database-and-prisma`, `kzn-testing-and-tdd` | `link-rotation-and-schedules.md`, `links-and-categories.md` |
| **CRUD Links ou Categorias** | `kzn-business-rules`, `kzn-backend-architecture`, `kzn-frontend-architecture`, `kzn-api-contracts` | `links-and-categories.md` |
| **Auth / Empresas / Roles / Convites** | `kzn-business-rules`, `kzn-security-and-permissions`, `kzn-api-contracts`, `kzn-testing-and-tdd` | `multi-tenancy-and-auth.md` |
| **Influenciadores / Página `/[slug]`** | `kzn-business-rules`, `kzn-backend-architecture`, `kzn-frontend-architecture`, `kzn-api-contracts` (+ `kzn-redis-and-jobs`, `kzn-testing-and-tdd` se envolver contabilização de acessos) | `influencers.md` (+ `click-tracking-and-dedup.md` se envolver redirect) |
| **Schema Prisma / Migrations / Queries** | `kzn-database-and-prisma` + skills em `../prisma/` | — |
| **Páginas, Hooks, Modais ou Estilos (Front)** | `kzn-frontend-architecture`, `kzn-api-contracts`, `kzn-coding-standards` | Apenas a do domínio da tela |

---

## 4. Índice das Skills do Projeto

- **Governança e Fluxo:** [kzn-development-workflow](../kzn-development-workflow/SKILL.md)
- **Regras de Negócio:** [kzn-business-rules](../kzn-business-rules/SKILL.md)
- **Arquitetura Backend:** [kzn-backend-architecture](../kzn-backend-architecture/SKILL.md)
- **Arquitetura Frontend:** [kzn-frontend-architecture](../kzn-frontend-architecture/SKILL.md)
- **Banco e Prisma:** [kzn-database-and-prisma](../kzn-database-and-prisma/SKILL.md) (complementa [prisma-cli](../prisma/prisma-cli/SKILL.md) e [prisma-client-api](../prisma/prisma-client-api/SKILL.md))
- **Redis e Cron Jobs:** [kzn-redis-and-jobs](../kzn-redis-and-jobs/SKILL.md)
- **Contratos de API:** [kzn-api-contracts](../kzn-api-contracts/SKILL.md)
- **Padrões de Código:** [kzn-coding-standards](../kzn-coding-standards/SKILL.md)
- **Testes e TDD:** [kzn-testing-and-tdd](../kzn-testing-and-tdd/SKILL.md)
- **Segurança e Permissões:** [kzn-security-and-permissions](../kzn-security-and-permissions/SKILL.md)
