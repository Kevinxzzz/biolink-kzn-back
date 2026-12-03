---
name: kzn-redis-and-jobs
description: >-
  Documenta o uso do Redis (chaves, scripts Lua atômicos, padrão de compensação
  at-least-once) e os cron workers de consolidação e rotação temporal do KZN.
  Use ao mexer em contadores de cliques, Lua scripts, consolidação ou cron jobs.
---

# KZN — Redis, Lua Scripts e Cron Jobs

## 1. Conexão e Topologia de Chaves

Conexão `ioredis` em `src/shared/database/redis.ts` via `env.REDIS_URL` (Docker local em `127.0.0.1:6379`).

| Padrão de Chave | Significado | Quem Incrementa | Quem Lê | Quem Decrementa / Consolida |
|---|---|---|---|---|
| `clicks:${enterpriseId}:${categoryId}` | Cliques pendentes do link ativo atual da categoria | `links.service.ts` (`processClickAndRedirect`) | `links.service.ts` (`getLinks`, `getEfootballManagerData`, rotações), `dashboard.service.ts` (`SCAN` + `MGET`), `cronIncrement.service.ts`, `cronTemporalRotation.service.ts` | `DECR_LUA_SCRIPT` em `activateLink`, `LIMITCLICKS`, `consolidateClicks`, `processTimerRotations`, `processScheduleRotations` |
| `influencer_clicks:${enterpriseId}:${influencerId}` | Acessos pendentes à página pública do influenciador (independente dos cliques dos grupos) | `influencer.service.ts` (`getPublicInfluencerBySlug`, via `GET /influencers/public/:slug`) | `influencer.service.ts` (`pipeline.get` / `get`), `dashboard.service.ts`, `cronIncrement.service.ts` | `DECR_LUA_SCRIPT` em `consolidateInfluencerClicks` (`redis.del` se influenciador for órfão) |

---

## 2. Scripts Lua Atômicos

1. **`CHECK_LIMIT_LUA_SCRIPT` (`src/modules/links/links.service.ts`)**:
   - Recebe `KEYS[1] = key`, `ARGV[1] = link.countClicks`, `ARGV[2] = config.limitClicks`.
   - Lê `pending = GET key || 0`. Se `(dbCount + pending) >= limit`, retorna `-1` (sinaliza necessidade de rotação); caso contrário executa `INCR key` atomicamente e retorna o novo valor.
2. **`DECR_LUA_SCRIPT` (`links.service.ts`, `cronIncrement.service.ts`, `cronTemporalRotation.service.ts`)**:
   - Recebe `KEYS[1] = key`, `ARGV[1] = amount`.
   - Decrementa via `DECRBY` somente se `current >= amount` (retorna `1`); caso contrário retorna `0` e não altera a chave.

---

## 3. Padrão de Consistência *At-Least-Once* e Compensação

Toda drenagem de cliques do Redis para o PostgreSQL segue este contrato:
1. Abre `prisma.$transaction`.
2. Adquire lock `FOR UPDATE` na tabela pai (`enterprise_category` ou `influencer`).
3. Lê `pending = redis.get(key)` **dentro do lock**.
4. Se `pending > 0`, executa os updates/upserts no PostgreSQL usando `getTodayBRTReferenceDate()`.
5. Executa `evalResult = await redis.eval(DECR_LUA_SCRIPT, 1, key, pending)` e guarda `compensatedAmount = evalResult === 0 ? 0 : pending`.
6. Se a transação falhar no `COMMIT` após o `DECRBY`, o bloco `catch` restaura os cliques perdidos executando `await redis.incrby(key, compensatedAmount)`.
   - Este fluxo é explicitamente validado em `src/tests/concurrency.integration.spec.ts` ("Crash Simulate entre Redis e PostgreSQL").

---

## 4. Cron Workers (`src/server.ts`)

| Worker | Frequência (`node-cron`) | Rotinas Executadas | Observações Críticas |
|---|---|---|---|
| `startConsolidationWorker` (`src/modules/cronIncrement/cronIncrement.worker.ts`) | `*/20 * * * *` (a cada 20 min) | `consolidateClicks()` + `consolidateInfluencerClicks()` | Usa `redis.scan(..., "COUNT", "100")`. Se categoria não tiver link ativo, pula mantendo chave no Redis. Se influenciador não existir mais, remove chave órfã (`redis.del`). |
| `startTemporalRotationWorker` (`src/modules/cronTemporalRotation/cronTemporalRotation.worker.ts`) | `* * * * *` (a cada 1 min) | `processTimerRotations()` + `processScheduleRotations()` | Agrupa `urlSchedule` vencidos por `categoryId` para evitar deadlocks e garante double-check após `FOR UPDATE`. |

---

## 5. Cuidados Operacionais
- **Nunca usar `redis.keys(...)` em código de produção** (apenas `redis.scan`, como já aplicado em `dashboard.service.ts` e `cronIncrement.service.ts`). `redis.keys` é aceitável apenas na limpeza de suítes de teste isoladas.
- Ao testar localmente no Windows/WSL/sandbox, garanta que o serviço Redis (`127.0.0.1:6379`) esteja acessível; caso contrário, os testes de integração travam tentando reconectar.
