---
name: kzn-backend-architecture
description: >-
  Documenta a arquitetura real do backend KZN (Express 5, estrutura modular,
  controllers, services, Zod, tratamento de erros, middlewares e configuração).
  Use ao criar ou modificar endpoints, módulos, middlewares ou configurações no biolink-back.
---

# KZN — Arquitetura do Backend (`biolink-back`)

## 1. Estrutura de Diretórios

```text
src/
├── server.ts                  # Inicializa cron workers, sobe HTTP server e graceful shutdown (SIGTERM/SIGINT)
├── app.ts                     # Express 5: trust proxy, helmet, corsConfig, express.json, rotas e errorHandler
├── modules/                   # Domínios isolados (router, controller, service, spec)
│   ├── auth/
│   ├── category/
│   ├── cronIncrement/         # Worker + service de consolidação Redis -> PG
│   ├── cronTemporalRotation/  # Worker + service de TIMER e SCHEDULE
│   ├── dashboard/
│   ├── influencer/
│   ├── links/
│   ├── schedules/
│   └── tokenInvite/
├── shared/
│   ├── config/                # env.ts (Zod env validation), rateLimit.ts
│   ├── database/              # prisma.ts (PrismaPg + pg.Pool), redis.ts (ioredis)
│   ├── errors/appError.ts     # Classe AppError(message, statusCode)
│   ├── middlewares/           # authenticate, hasRole, checkEnterprise, onlyUsers, onlyInfluencers, errorHandler
│   ├── security/cors.ts       # Origin allowlist + credentials: true
│   ├── types/                 # auth.type.ts, dashboard.type.ts, token.ts, express.d.ts
│   ├── utils/                 # cookie.ts, dateUtils.ts, domain.ts, linkUtils.ts
│   └── zod/                   # Schemas de validação por módulo
└── tests/                     # Testes de integração HTTP e concorrência
```

---

## 2. Fluxo de uma Requisição HTTP

1. **Middlewares globais (`src/app.ts`)**: `trust proxy` (se `env.TRUST_PROXY`) → `disable("x-powered-by")` → `helmet({ contentSecurityPolicy: false })` → `corsConfig` → `express.json()`.
2. **Roteadores por módulo**: `/auth`, `/links`, `/categories`, `/schedules`, `/token-invites`, `/influencers`, `/dashboard`.
3. **Middlewares de rota**: `authLimiter` (rotas sensíveis), `authenticate` (`req.user`), `hasRole(...)` (ver [kzn-security-and-permissions](../kzn-security-and-permissions/SKILL.md)).
4. **Controller**:
   - Faz parse da entrada via Zod (`req.body`, `req.query`);
   - Converte `ZodError` em `next(new AppError(message, 400))`;
   - Extrai `req.user!.enterpriseId` e/ou `extractDomain(req)` / `extractBaseUrl(req)`;
   - Delega integralmente a lógica de negócio ao Service.
5. **Service**:
   - Contém regras de negócio, transações Prisma, locks `FOR UPDATE` e operações Redis;
   - Lança `AppError` para erros de domínio esperados (`400`, `401`, `403`, `404`, `409`).
6. **`errorHandler` (`src/shared/middlewares/errorHandler.ts`)**:
   - Se `err instanceof AppError` → responde `{ message: err.message }` com `err.statusCode`.
   - Caso contrário → loga no console (exceto `NODE_ENV === "test"`) e responde `500 { message: "Erro interno do servidor" }` sem vazar stack trace.

---

## 3. Configuração, Ambiente e Multi-tenancy

- **Variáveis de ambiente (`src/shared/config/env.ts`)**: validadas com Zod no startup (falha imediata se ausentes/inválidas). Obrigatórias sem default: `KZN_URL`, `ALECIO_URL`, `IMPERIO_URL`. Possuem default em dev: `NODE_ENV`, `PORT` (`3000`), `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`.
- **Resolução de domínio (`src/shared/utils/domain.ts`)**:
  - `extractDomain(req)` verifica em ordem: `req.headers.origin` → `req.headers['x-forwarded-host']` → `req.hostname`, normalizando com `normalizeDomain` (remove protocolo, path e porta).
  - `extractBaseUrl(req)` retorna `${protocol}://${host}` para compor URLs públicas (`personalUrl` de influenciadores).
- **Direção de dependências (sem ciclos)**: `modules/*` importam `shared/*`; `shared/*` **nunca** importa `modules/*`. Comunicação entre módulos ocorre via importação pontual de service (ex.: `tokenInvite.service.ts` importa `createUserValidationAndHash` de `auth.service.ts`).
