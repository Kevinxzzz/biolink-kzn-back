---
title: Rotação Automática de Links e Agendamentos
---

# Rotação Automática de Links e Agendamentos

## 1. Objetivo da Funcionalidade
Alternar automaticamente o link ativo (`enterpriseUrl.active = true`) dentro de uma categoria segundo quatro estratégias (`MANUAL`, `LIMITCLICKS`, `TIMER`, `SCHEDULE`), consolidando cliques pendentes antes de cada troca e prevenindo condições de corrida.

## 2. Conceitos Envolvidos
- **`ToggleType`**: `MANUAL` | `LIMITCLICKS` | `TIMER` | `SCHEDULE`.
- **`CategoryRotation`**: configuração 1:1 de cada categoria (`toggleType`, `limitClicks`, `timerInMinutes`, `timerStartedAt`).
- **Pool de rotação (`inRotationPool`)**: define se um link é elegível para `LIMITCLICKS`, `TIMER` e ativação manual.
- **`UrlSchedule`**: agendamento com `enterpriseUrlId`, `dateTime` e `active`.

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** Configuração pode ser por categoria (`PATCH /categories/:id/rotation`) ou global para todas as categorias da empresa (`PATCH /categories/rotation`).
- **[REGRA CONFIRMADA]** Sanitização de estado ao salvar `categoryRotation`:
  - `LIMITCLICKS`: exige `limitClicks` inteiro positivo (`> 0`); zera `timerInMinutes` e `timerStartedAt`.
  - `TIMER`: exige `timerInMinutes` inteiro positivo (`> 0`); define `timerStartedAt = new Date()`; zera `limitClicks`.
  - `MANUAL` e `SCHEDULE`: zeram `limitClicks`, `timerInMinutes` e `timerStartedAt`.
- **[REGRA CONFIRMADA]** **Seleção do próximo link (`getNextEligibleLink` em `src/shared/utils/linkUtils.ts`):**
  - Considera apenas links da mesma empresa e categoria com `inRotationPool: true`;
  - Ordena por `order ASC, createAt ASC, id ASC`;
  - Faz loop circular `(currentIndex + 1) % length`; se o link atual não estiver no pool, escolhe o primeiro elegível; se houver `0` ou apenas o próprio link atual no pool, retorna `null`.
- **[REGRA CONFIRMADA]** **Modo `LIMITCLICKS` (`links.service.ts`):**
  - Verifica atomicamente via script Lua (`CHECK_LIMIT_LUA_SCRIPT`) se `link.countClicks + redisPending >= config.limitClicks`.
  - Se não atingiu o limite, o próprio Lua faz `INCR` e redireciona.
  - Se atingiu (`-1`), abre transação com `FOR UPDATE` em `enterprise_category`:
    - Se existir `nextLink`: consolida `pending` no link antigo (`active: false`, `countClicks += pending`) e em `enterpriseCountDailyClicks`, decrementa Redis via `DECR_LUA_SCRIPT` (com rollback `incrby`), ativa `nextLink` com **`countClicks: 0`**, e executa `redis.incr(key)` para contabilizar o clique atual já no novo link.
    - Se não existir `nextLink`: consolida `pending` no link atual (mantendo-o ativo) e executa `redis.incr(key)`.
  - **[COMPORTAMENTO NO CÓDIGO]** **[REGRA CONFIRMADA]** Diferente de `activateLink`, `cronIncrement` e `cronTemporalRotation`, o fluxo de `LIMITCLICKS` em `links.service.ts:451-490` faz upsert em `enterpriseCountDailyClicks`, mas **não** faz upsert em `urlCountDailyClicks` para os cliques consolidados no momento da rotação por limite.
- **[REGRA CONFIRMADA]** **Modo `TIMER` (`cronTemporalRotation.service.ts`, worker a cada 1 min):**
  - Verifica `timerStartedAt + timerInMinutes * 60000 <= now`;
  - Em transação com `FOR UPDATE` em `enterprise_category` + double-check da expiração:
    - Só rotaciona se houver `nextLink && nextLink.id !== currentActive.id`;
    - Consolida `pending` em `enterpriseUrl`, `enterpriseCountDailyClicks` e `urlCountDailyClicks`, decrementando Redis via `DECR_LUA_SCRIPT`;
    - Desativa link atual, ativa `nextLink` e reinicia `timerStartedAt = new Date()`.
  - **[COMPORTAMENTO NO CÓDIGO]** **[REGRA CONFIRMADA]** Na ativação do `nextLink` pelo modo `TIMER`, `countClicks` do `nextLink` **não** é zerado (diferente de `LIMITCLICKS` e `activateLink`). 
- **[REGRA CONFIRMADA]** **Modo `SCHEDULE` (`schedules.service.ts` + `cronTemporalRotation.service.ts`, worker a cada 1 min):**
  - Criação (`POST /schedules`) exige `dateTime > new Date()`.
  - Não pode haver dois agendamentos com `active: true` para o mesmo `dateTime` na mesma categoria (concorrência protegida por `FOR UPDATE` em `enterprise_category`, retorna HTTP `409`).
  - Na execução do cron, agrupa vencidos (`active: true` e `dateTime <= now`) por categoria e ordena `dateTime ASC`.
  - O agendamento **ignora `inRotationPool`** (ativa o link agendado mesmo se `inRotationPool === false`).
  - Se houver link ativo diferente do agendado, consolida `pending` no link antigo (`enterpriseUrl`, `enterpriseCountDailyClicks`, `urlCountDailyClicks`) e desativa-o; ativa o link agendado (também sem zerar `countClicks`) e marca `urlSchedule.active = false`.
  - **[REGRA CONFIRMADA]** `processScheduleRotations` consulta apenas `urlSchedule` cuja categoria possua `categoryRotation.toggleType === "SCHEDULE"` e revalida `toggleType === "SCHEDULE"` via `tx.categoryRotation.findUnique` após o lock `FOR UPDATE` (isolamento multi-tenant e proteção contra concorrência).
  - **[REGRA CONFIRMADA]** Ao ativar o modo `"SCHEDULE"` (`updateCategoryRotationConfig` ou `updateAllCategoriesRotationConfig`), agendamentos ativos já vencidos (`dateTime <= now`) da(s) categoria(s) são automaticamente desativados (`active: false`) na mesma transação `FOR UPDATE`, preservando agendamentos futuros e impedindo disparo retroativo ao reativar o modo.

## 4. Comportamentos Esperados
- **Frontend (`RotationSection.tsx` + `ScheduleConfig.tsx` em `/dashboard/settings`)**:
  - Edita a rotação **global** via `useGlobalRotation` (`GET/PATCH /categories/rotation`);
  - No modo `TIMER`, `IPhoneTimerPicker` converte meses (30d), dias, horas, minutos e segundos em `timerInMinutes` (fallback `60` se `0`);
  - No modo `SCHEDULE`, exibe formulário e lista de agendamentos (`/schedules`).

## 5. Exceções
- `LIMITCLICKS` sem `limitClicks` positivo ou `TIMER` sem `timerInMinutes` positivo: HTTP `400` (Zod `superRefine`).
- Criação de schedule com `dateTime <= now`: HTTP `400`.
- Conflito de `dateTime` ativo na mesma categoria: HTTP `409`.
- Link ou agendamento não pertencente à empresa: HTTP `404`.

## 6. Restrições
- Não há UI no frontend para configurar rotação individual por categoria (`GET/PATCH /categories/:id/rotation` existem apenas na API até o momento).
- Alterar o link ativo de uma categoria exige sempre consistência entre PostgreSQL e Redis (`clicks:${enterpriseId}:${categoryId}`).

## 7. Relacionamentos com Outras Funcionalidades
- **Cliques e Dashboard**: toda consolidação feita durante rotação (`LIMITCLICKS`, `TIMER`, `SCHEDULE`, `activateLink`) grava `enterpriseCountDailyClicks` (e na maioria dos fluxos `urlCountDailyClicks`) usando `getTodayBRTReferenceDate()`.
- **Categorias**: novas categorias herdam a configuração não-`MANUAL` existente na empresa.

## 8. Fluxo de Execução (E2E)
1. **Configuração**: Usuário escolhe modo em `/dashboard/settings` → `PATCH /categories/rotation` → backend trava categorias da empresa com `FOR UPDATE` e atualiza todas as `categoryRotation`.
2. **Rotação por clique (`LIMITCLICKS`)**: ocorre de forma síncrona dentro de `GET /links/redirect/:categoryId` no instante em que `dbCount + pending >= limitClicks`.
3. **Rotação temporal (`TIMER` / `SCHEDULE`)**: `cronTemporalRotation.worker.ts` dispara a cada 1 minuto (`* * * * *`), chama `processTimerRotations()` e `processScheduleRotations()`, travando cada categoria com `FOR UPDATE` antes de rotacionar e consolidar o Redis.

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/category/category.{router,controller,service,spec}.ts`
  - `src/modules/links/{links.service,links.spec}.ts`
  - `src/modules/schedules/{schedules.router,schedules.controller,schedules.service,schedules.spec}.ts`
  - `src/modules/cronTemporalRotation/{cronTemporalRotation.worker,cronTemporalRotation.service,cronTemporalRotation.spec}.ts`
  - `src/shared/utils/linkUtils.ts`, `src/shared/zod/{category,schedules}.zod.ts`
- **Frontend (`biolink-kzn-front`):**
  - `src/app/(dashboard)/dashboard/settings/page.tsx`
  - `src/components/ComponentsPage/settingsPage/RotationSection/{RotationSection,TimerConfig,LimitClicksConfig,ScheduleConfig,ScheduleList,ScheduleEditModal,ManualConfig}.tsx`
  - `src/hooks/rotation/useGlobalRotation.ts`, `src/hooks/schedule/{useSchedules,useScheduleMutations}.ts`
  - `src/service/{categoryService,scheduleService}.ts`, `src/types/{categoryType,scheduleType}.ts`

## 10. Endpoints Relacionados
- Rotação: `GET/PATCH /categories/rotation`, `GET/PATCH /categories/:id/rotation`
- Schedules: `POST /schedules`, `GET /schedules`, `GET /schedules/:id`, `PATCH /schedules/:id`, `DELETE /schedules/:id`

## 11. Models e Relacionamentos Envolvidos
- `categoryRotation` (1:1 `enterpriseCategory`)
- `enterpriseUrl` (1:N `urlSchedule`)
- `urlSchedule` (N:1 `enterpriseUrl`)

## 12. Testes Existentes
- `src/modules/category/category.spec.ts`
- `src/modules/links/links.spec.ts`
- `src/modules/schedules/schedules.spec.ts`
- `src/modules/cronTemporalRotation/cronTemporalRotation.spec.ts`
- `src/tests/concurrency.integration.spec.ts`

## 13. Cuidados ao Realizar Alterações
- **Ordem de locks:** sempre travar `enterprise_category` (`FOR UPDATE`) antes de manipular `enterpriseUrl`, `categoryRotation`, `urlSchedule` e chaves Redis, evitando deadlocks.
- **Compensação Redis:** qualquer decremento via `DECR_LUA_SCRIPT` dentro de `$transaction` deve guardar `compensatedAmount` para devolver ao Redis (`incrby`) se a transação falhar no `COMMIT`.
- Atenção à diferença atual entre `LIMITCLICKS`/`activateLink` (que zeram `countClicks` do link ativado) e `TIMER`/`SCHEDULE` (que não zeram), além da ausência de `urlCountDailyClicks` em `LIMITCLICKS`.
