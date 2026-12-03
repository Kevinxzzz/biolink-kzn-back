---
name: kzn-testing-and-tdd
description: >-
  Define como escrever e executar testes no backend (Jest + Supertest sobre dist/,
  testes unitários mockados vs integração real PG+Redis, isolamento de tenant) e
  como validar o frontend (lint, typecheck, build). Use em toda etapa de TDD e validação.
---

# KZN — Testes, TDD e Validação

## 1. Como o Jest Funciona no Backend (`biolink-back`)

**Regra crítica (`jest.config.js`):**
```js
testMatch: ["<rootDir>/dist/**/*.spec.js"]
```
O Jest executa os arquivos **compilados em `dist/`**, não os `.ts` em `src/`.
- **Sempre rode `npm run build` (`prisma generate && tsc`) antes de rodar `npx jest ... --runInBand`**, ou execute `npm test` (que roda `npm run build && jest --runInBand`).
- Nunca execute as suítes de integração em paralelo sem `--runInBand`, pois compartilham PostgreSQL e Redis locais.

---

## 2. Os Dois Tipos de Teste no Backend

### A. Testes Unitários com Mocks (`src/modules/*/*.spec.ts`, `src/shared/**/*.spec.ts`)
- Módulos com mocks de Prisma/Redis/libs: `auth.spec.ts`, `category.spec.ts`, `links.spec.ts`, `schedules.spec.ts`, `influencer.spec.ts`, `tokenInvite.spec.ts`, `cronIncrement.spec.ts`, `cronTemporalRotation.spec.ts`, `middlewares.spec.ts`, `domain.spec.ts`, `cookie.spec.ts`.
- Padrão: `jest.mock("../../shared/database/prisma", ...)` e `jest.mock("../../shared/database/redis", ...)`, limpando mocks no `beforeEach` com `jest.clearAllMocks()`.

### B. Testes de Integração Reais (PostgreSQL + Redis)
- Arquivos: `src/modules/dashboard/dashboard.spec.ts`, `src/tests/concurrency.integration.spec.ts`, `src/tests/cookie.integration.spec.ts`.
- **Regras obrigatórias de higiene e isolamento:**
  1. Crie enterprises/applications exclusivas da suíte no `beforeAll`.
  2. No `beforeEach`, **delete apenas registros dos IDs de teste** (`where: { enterpriseId: { in: [...] } }`) — evite `deleteMany({})` global em `enterpriseCountDailyClicks` / `influencer` para não apagar dados locais de desenvolvimento (`dashboard.spec.ts` segue esse padrão).
  3. Atenção: `concurrency.integration.spec.ts` e `cookie.integration.spec.ts` usam `redis.flushall()` no `beforeEach`.
  4. No `afterAll`, remova os registros de teste e encerre **todas** as conexões abertas para evitar open handles: `await prisma.$disconnect()`, `await pool.end()`, `await redis.quit()`.
  5. Para assinar JWT manualmente em testes HTTP (`cookie.integration.spec.ts`), inclua `applicationId` compatível com o domínio em `Host`/`Origin`.

---

## 3. Fluxo TDD Recomendado

1. Escreva primeiro um teste em `*.spec.ts` reproduzindo o bug ou especificando o novo requisito (cobrindo sucesso, isolamento de tenant e casos de borda/erro).
2. Compile (`npm run build`) e execute o teste direcionado (`npx jest dist/.../*.spec.js --runInBand`) confirmando que falha pelo motivo esperado.
3. Implemente a alteração mínima no código de produção.
4. Recompile (`npm run build`), valide o teste direcionado e depois execute a suíte completa (`npx jest --runInBand`).

---

## 4. Estado Atual de Testes e Validação no Frontend (`biolink-kzn-front`)

- **[COMPORTAMENTO NO CÓDIGO]** Atualmente o `biolink-kzn-front/package.json` **não possui** framework de testes automatizados (`jest`/`vitest`/`playwright`) instalado. Não instale dependências de teste sem aprovação explícita no plano.
- **Comandos de validação obrigatórios no frontend:**
  1. `npm run lint` (`eslint`)
  2. `npx tsc --noEmit` (checagem estrita de tipos)
  3. `npm run build` (`next build`)

---

## 5. Nota sobre Infraestrutura

Se PostgreSQL (`127.0.0.1:5432`) ou Redis (`127.0.0.1:6379`) não estiverem rodando ou acessíveis no ambiente, os testes de integração falharão na conexão (`ECONNREFUSED`/`EACCES`). Suba com `docker compose up -d` quando permitido ou reporte explicitamente que os testes de integração não puderam ser validados.
