---
name: kzn-database-and-prisma
description: >-
  Documenta o schema real PostgreSQL 17 + Prisma 7 do KZN, adapter PrismaPg,
  constraints únicas, cascatas, convenções de timestamps/datas e locking pessimista
  FOR UPDATE. Use ao alterar prisma/schema.prisma, escrever queries ou transações.
---

# KZN — Banco de Dados e Prisma (`biolink-back`)

Para referência genérica de CLI e Client API do Prisma 7, consulte as skills já instaladas em [prisma-cli](../prisma/prisma-cli/SKILL.md) e [prisma-client-api](../prisma/prisma-client-api/SKILL.md). Esta Skill cobre apenas o que é **específico do KZN**.

---

## 1. Conexão e Configuração

- **Motor**: PostgreSQL 17 (`docker-compose.yml` expõe `127.0.0.1:5432/biolink`).
- **Prisma 7 + Driver Adapter (`src/shared/database/prisma.ts`)**: usa `pg.Pool` (`max: 10`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`) com `@prisma/adapter-pg` (`PrismaPg`).
- **Logging**: `['query', 'info', 'warn', 'error']` em `development`, `[]` em `test`, `['error']` em `production`.

---

## 2. Mapa de Models, Constraints e Convenções (`prisma/schema.prisma`)

Todos os IDs são `@id @default(uuid()) @db.Uuid`.

| Model (`@@map`) | Constraints Únicas Críticas | Relacionamentos e Cascatas |
|---|---|---|
| `application` (`application`) | `domain` | 1:1 `enterprise` |
| `enterprise` | `email`, `phoneNumber`, `applicationId` | N:1 `application`; `onDelete: Cascade` para `user`, `influencer`, `enterpriseUrl`, `enterpriseCategory`, `enterpriseCountDailyClicks`, `enterpriseTokenInvite` |
| `role` (`role`) | — (`UserRole`: `OWNER`, `ADMIN`) | 1:N `user` |
| `user` (`user`) | `@@unique([email, enterpriseId])` | N:1 `enterprise` (Cascade), N:1 `role` |
| `enterpriseTokenInvite` (`enterprise_token_invite`) | `@@unique([token, enterpriseId])` | N:1 `enterprise` (Cascade), N:1 `user` (`createdById`), 1:N `userTokenInvite` |
| `userTokenInvite` (`user_token_invite`) | — | N:1 `enterpriseTokenInvite` (Cascade), N:1 `user` (`usedBy`) |
| `influencer` | `@@unique([email, enterpriseId])`, `@@unique([slug, enterpriseId])`, `@@unique([personalUrl, enterpriseId])` | N:1 `enterprise` (Cascade), 1:N `influencerPlatformUrl`, 1:N `influencerCountDailyClicks` |
| `platform` | — (`Platform`: `TIKTOK`, `INSTAGRAM`, `YOUTUBE`) | 1:N `influencerPlatformUrl` |
| `influencerPlatformUrl` (`influencer_platform_url`) | — | N:1 `influencer` (Cascade), N:1 `platform` |
| `enterpriseCategory` (`enterprise_category`) | `@@unique([name, enterpriseId])` | N:1 `enterprise` (Cascade), 1:N `enterpriseUrl`, 1:1 `categoryRotation` |
| `categoryRotation` (`category_rotation`) | `categoryId` (`@unique`) | 1:1 `enterpriseCategory` (Cascade) |
| `enterpriseUrl` (`enterprise_url`) | `@@unique([url, enterpriseId])` | N:1 `enterprise` (Cascade), N:1 `enterpriseCategory` (Cascade), 1:N `urlSchedule`, 1:N `urlCountDailyClicks` |
| `urlSchedule` (`url_schedule`) | — | N:1 `enterpriseUrl` (Cascade) |
| `enterpriseCountDailyClicks` (`enterprise_count_daily_clicks`) | `@@unique([enterpriseId, referenceDate])` | `referenceDate` `@db.Date`; N:1 `enterprise` (Cascade) |
| `urlCountDailyClicks` (`url_count_daily_clicks`) | `@@unique([enterpriseUrlId, referenceDate])` | `referenceDate` `@db.Date`; N:1 `enterpriseUrl` (Cascade); armazena também `enterpriseId` |
| `influencerCountDailyClicks` (`influencer_count_daily_clicks`) | `@@unique([influencerId, referenceDate])` | `referenceDate` `@db.Date`; N:1 `influencer` (Cascade) |

### Atenções Obrigatórias do Schema
1. **Timestamps explícitos (`createAt` / `updateAt`):** apenas `application` possui `@default(now())` e `@updatedAt`. Em **todos os outros models**, `createAt` e `updateAt` são obrigatórios e devem ser passados explicitamente (`new Date()`).
2. **Datas diárias (`@db.Date`):** use sempre `getTodayBRTReferenceDate()` (`src/shared/utils/dateUtils.ts`) para gravar e consultar `referenceDate` (`YYYY-MM-DDT00:00:00.000Z` no dia BRT), e manipule intervalos usando métodos UTC (`setUTCDate`, `setUTCMonth`).

---

## 3. Padrão de Transações e Locking Pessimista (`FOR UPDATE`)

Operações concorrentes usam `prisma.$transaction` com `tx.$executeRaw` ou `tx.$queryRaw` aplicando `FOR UPDATE` nas tabelas pai para serializar concorrência e evitar deadlocks:

| Tabela Travada (`FOR UPDATE`) | Onde é Usado | Finalidade |
|---|---|---|
| `"enterprise"` | `createLink`, `reorderLinks` (`links.service.ts`) | Serializar cálculo de `order` e reordenação |
| `"enterprise_category"` | `activateLink`, `processClickAndRedirect` (`LIMITCLICKS`), `updateCategoryRotationConfig`, `updateAllCategoriesRotationConfig`, `createSchedule`, `updateSchedule`, `consolidateClicks`, `processTimerRotations`, `processScheduleRotations` | Garantir exclusividade de link ativo, conflito de agendamento e sincronização PG ↔ Redis |
| `"influencer"` | `consolidateInfluencerClicks` (`cronIncrement.service.ts`) | Serializar atualização de `counterEntries` e `influencerCountDailyClicks` |
| `"enterprise_token_invite"` | `registerViaToken` (`tokenInvite.service.ts`) | Garantir que `maxUses` não seja excedido por registros simultâneos |

---

## 4. Seeds Disponíveis

- `npm run prisma:seed` (`prisma/seed.ts`): cria `Roles` (`OWNER`, `ADMIN`), `Platforms` (`TIKTOK`, `INSTAGRAM`, `YOUTUBE`), `Applications` (`KZN`, `ALECIO`), `enterprises`/`users` dev (`dev@gmail.com`) e categoria `"efootball"` com 5 links.
- `npm run prisma:seedStage` (`prisma/seedStage.ts`): mesma estrutura base com 5 categorias de exemplo.
