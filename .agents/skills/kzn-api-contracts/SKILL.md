---
name: kzn-api-contracts
description: >-
  Catálogo completo dos contratos HTTP entre backend (biolink-back) e frontend
  (biolink-kzn-front): rotas, autenticação, payloads, formatos exatos de envelope
  de resposta, mapeamentos do frontend, erros e cookies. Use ao alterar ou integrar endpoints.
---

# KZN — Contratos de API (Backend ↔ Frontend)

## 1. Convenções Gerais de Transporte

- **Base URL no Frontend**: `process.env.NEXT_PUBLIC_API_URL` (`src/service/httpClient.ts`), sempre com `withCredentials: true`.
- **Autenticação**: Header `Authorization: Bearer <jwt>` + cookie `HttpOnly` `kzn_auth_token` definido no login.
- **Identificação de Tenant (Domínio)**: extraída pelo backend via `extractDomain(req)` (`Origin` → `X-Forwarded-Host` → `req.hostname`).
- **Contrato de Erros**: `errorHandler.ts` retorna `{ message: string }` com HTTP `4xx`/`5xx`; `httpClient.ts` lê `data?.message || data?.error` e instancia `ApiError(message, status, details, redirect)`.
- **ATENÇÃO AOS ENVELOPES DE RESPOSTA:** nem todas as rotas usam `{ data: ... }`. Preserve exatamente o formato atual de cada endpoint.

---

## 2. Catálogo de Endpoints e Consumo no Frontend

### `/auth` (`src/modules/auth/auth.router.ts` ↔ `authService.ts` / `enterpriseService.ts`)
| Método & Rota | Auth | Payload / Query | Resposta HTTP (formato real) |
|---|---|---|---|
| `POST /auth/register/enterprise` | Pública (`authLimiter`) | `{ company: { name, email, phone }, user: { name, email, password, confirmPassword } }` | `201 { message, data: { enterpriseId, userId } }` |
| `POST /auth/login` | Pública (`authLimiter`) | `{ email, password }` | `200 { token }` + `Set-Cookie: kzn_auth_token` |
| `POST /auth/logout` | Pública | — | `200 { message }` + `clearCookie(kzn_auth_token)` |
| `GET /auth/me` | `authenticate` | — | `200 { name, email, role?, enterprise, application }` (sem envelope `data`) |

### `/token-invites` (`src/modules/tokenInvite/tokenInvite.router.ts` ↔ `invitationService.ts` / `enterpriseService.ts`)
| Método & Rota | Auth | Payload / Query | Resposta HTTP & Adaptação no Front |
|---|---|---|---|
| `GET /token-invites/invite/:token/validate` | Pública | — | `200 { id, enterpriseId, enterpriseName, valid: true }`. Front (`validateToken`) inspeciona `404` e mensagens (`"expirou"`, `"limite"`, `"máximo de usos"`, `"não encontrado"`). |
| `POST /token-invites/invite/:token/register` | Pública (`authLimiter`) | `{ name, email, password, confirmPassword }` | `201 { message, data: { userId, enterpriseId } }` |
| `POST /token-invites` | `OWNER` | `{ expiresInHours, maxUses? }` | `201 { message, data: tokenInvite }` |
| `GET /token-invites` | `OWNER` | — | `200 [...]` (array direto sem `{ data }`). Front mapeia `ATIVO→VALID`, `ESGOTADO→USED`, `EXPIRADO→EXPIRED` e `accountType: "ADMIN"`. |
| `DELETE /token-invites/:id` | `OWNER` | — | `200 { message }` |

### `/categories` (`src/modules/category/category.router.ts` ↔ `categoryService.ts`)
| Método & Rota | Auth | Payload | Resposta HTTP |
|---|---|---|---|
| `GET /categories/public` | Pública (domínio) | — | `200 { data: [{ id, name }] }` |
| `POST /categories` | `OWNER`/`ADMIN` | `{ name }` | `201 { data: Category }` |
| `GET /categories` | `OWNER`/`ADMIN` | — | `200 { data: Category[] }` |
| `GET /categories/:id` | `OWNER`/`ADMIN` | — | `200 { data: Category }` |
| `PATCH /categories/:id` | `OWNER`/`ADMIN` | `{ name }` | `200 { data: Category }` |
| `DELETE /categories/:id` | `OWNER`/`ADMIN` | — | `204` (sem body) |
| `GET /categories/rotation` | `OWNER`/`ADMIN` | — | `200 { data: CategoryRotation }` |
| `PATCH /categories/rotation` | `OWNER`/`ADMIN` | `{ toggleType, limitClicks?, timerInMinutes? }` | `200 { message, updatedCount }` |
| `GET /categories/:id/rotation` | `OWNER`/`ADMIN` | — | `200 { data: CategoryRotation }` |
| `PATCH /categories/:id/rotation` | `OWNER`/`ADMIN` | `{ toggleType, limitClicks?, timerInMinutes? }` | `200 { data: CategoryRotation }` |

### `/links` (`src/modules/links/links.router.ts` ↔ `linkService.ts`)
| Método & Rota | Auth | Payload / Query | Resposta HTTP |
|---|---|---|---|
| `GET /links/redirect/:categoryId` | Pública (lê cookies `kzn_auth_token` e `kzn_visitor_id`) | `?influencer=<slug>` (aceito e **ignorado**) | `302` redirect para `url` (+ `Set-Cookie: kzn_visitor_id`) |
| `POST /links` | `OWNER`/`ADMIN` | `{ title, url, categoryId }` | `201 { data: Link }` |
| `GET /links` | `OWNER`/`ADMIN` | `?categoryId=<uuid>` | `200 { data: Link[] }` (`countClicks` já inclui Redis pendente se `active: true`) |
| `GET /links/:id` | `OWNER`/`ADMIN` | — | `200 { data: Link }` |
| `PATCH /links/reorder` | `OWNER`/`ADMIN` | `{ categoryId?, links: [{ id, order }] }` | `200 { data: Link[] }` |
| `PATCH /links/:id` | `OWNER`/`ADMIN` | `{ title?, url?, categoryId? }` | `200 { data: Link }` |
| `DELETE /links/:id` | `OWNER`/`ADMIN` | — | `204` |
| `PATCH /links/:id/activate` | `OWNER`/`ADMIN` | — | `200 { data: Link }` |
| `GET /links/efootball/alecio` | `OWNER`/`ADMIN` | — | `200 { categoryId, links, activeLink, status }` (sem `{ data }`) |
| `PUT /links/change-next-group` | `OWNER`/`ADMIN` | — | `200 { status: 200, url }` (sem `{ data }`) |

### `/schedules` (`src/modules/schedules/schedules.router.ts` ↔ `scheduleService.ts`)
| Método & Rota | Auth | Payload | Resposta HTTP |
|---|---|---|---|
| `POST /schedules` | `OWNER`/`ADMIN` | `{ enterpriseUrlId, dateTime }` (`dateTime > now`) | `201 { data: Schedule }` |
| `GET /schedules` | `OWNER`/`ADMIN` | — | `200 { data: Schedule[] }` |
| `GET /schedules/:id` | `OWNER`/`ADMIN` | — | `200 { data: Schedule }` |
| `PATCH /schedules/:id` | `OWNER`/`ADMIN` | `{ enterpriseUrlId?, dateTime?, active? }` | `200 { data: Schedule }` |
| `DELETE /schedules/:id` | `OWNER`/`ADMIN` | — | `204` |

### `/influencers` (`src/modules/influencer/influencer.router.ts` ↔ `influencerService.ts`)
| Método & Rota | Auth | Payload | Resposta HTTP |
|---|---|---|---|
| `GET /influencers/public/:slug` | Pública (domínio; lê cookies `kzn_auth_token` e `kzn_influencer_visitor_id`) | — | `200 { data: { id, name, slug, personalUrl, urlImgProfile, imgKey } }` (+ `Set-Cookie: kzn_influencer_visitor_id` quando o acesso é contabilizado). Contabiliza o acesso ao influenciador. |
| `POST /influencers` | `OWNER`/`ADMIN` | `{ name, slug, email?, urlImgProfile?, imgKey? }` | `201 { data: Influencer }` |
| `GET /influencers` | `OWNER`/`ADMIN` | — | `200 { data: Influencer[] }` (`counterEntries` inclui Redis pendente) |
| `GET /influencers/:id` | `OWNER`/`ADMIN` | — | `200 { data: Influencer }` |
| `PATCH /influencers/:id` | `OWNER` | `{ name?, slug?, email?, urlImgProfile?, imgKey? }` | `200 { data: Influencer }` |
| `DELETE /influencers/:id` | `OWNER` | — | `204` |

### `/dashboard` (`src/modules/dashboard/dashboard.router.ts` ↔ `dashboardService.ts`)
| Método & Rota | Auth | Query | Resposta HTTP & Adaptação no Front |
|---|---|---|---|
| `GET /dashboard` | `authenticate` | `period=dia\|mes\|ano` (default `dia`), `linkId?` (UUID), `influencerId?` (UUID) — `linkId` e `influencerId` mutuamente exclusivos | `200 { status: { totalClicks, clicksToday }, evolution: [{ date, clicks }], topLinks, topInfluencers, allLinks, allInfluencers, influencerEvolution }` (sem `{ data }`). `evolution[].date` e `influencerEvolution[].date` retornam `"YYYY-MM-DD"` para `dia`/`mes` e `"YYYY-MM"` para `ano`. Front (`dashboardService.ts`) mapeia `status→overview` e `evolution→chartData`. |
