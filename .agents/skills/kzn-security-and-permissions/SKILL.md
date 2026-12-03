---
name: kzn-security-and-permissions
description: >-
  Define a matriz de permissões por rota/role, regras de isolamento multi-tenant,
  segurança HTTP (Helmet, CORS, Rate Limit), proteção de JWT/cookies e guardas do
  frontend no KZN. Use ao mexer em rotas, autenticação, roles, cookies ou CORS.
---

# KZN — Segurança, Permissões e Isolamento Multi-Tenant

## 1. Matriz de Permissões por Módulo e Role

| Recurso / Rota | Público | Autenticado (`USER`) | Restrição Adicional |
|---|---|---|---|
| `POST /auth/login`, `POST /auth/register/enterprise` | Sim (`authLimiter`) | — | Exige domínio válido em `application` |
| `POST /auth/logout` | Sim | Sim | Limpa cookie `kzn_auth_token` |
| `GET /auth/me` | Não | `OWNER`, `ADMIN` (e `INFLUENCER` previsto) | `authenticate` |
| `GET /token-invites/invite/:token/validate` | Sim | — | Escopado por domínio |
| `POST /token-invites/invite/:token/register` | Sim (`authLimiter`) | — | Escopado por domínio; cria `ADMIN` |
| `POST/GET/DELETE /token-invites*` | Não | `OWNER` apenas | `hasRole(OWNER)` + `enterpriseId` |
| `GET /categories/public` | Sim | — | Apenas categorias com link ativo do domínio |
| `CRUD /categories` e `*/rotation` | Não | `OWNER`, `ADMIN` | `hasRole(OWNER, ADMIN)` + `enterpriseId` |
| `GET /links/redirect/:categoryId` | Sim | Sim (não conta clique) | Cookie `kzn_auth_token` silencioso; `kzn_visitor_id` |
| `CRUD /links`, `reorder`, `activate`, `/efootball/alecio`, `/change-next-group` | Não | `OWNER`, `ADMIN` | `hasRole(OWNER, ADMIN)` + `enterpriseId` |
| `CRUD /schedules` | Não | `OWNER`, `ADMIN` | `hasRole(OWNER, ADMIN)` + `enterpriseId` |
| `GET /influencers/public/:slug` | Sim | Sim (não conta acesso) | Escopado pelo `applicationId` do domínio; cookie `kzn_auth_token` silencioso; `kzn_influencer_visitor_id` |
| `POST/GET /influencers`, `GET /influencers/:id` | Não | `OWNER`, `ADMIN` | `hasRole(OWNER, ADMIN)` + `enterpriseId` |
| `PATCH/DELETE /influencers/:id` | Não | `OWNER` apenas | `hasRole(OWNER)` + `enterpriseId` |
| `GET /dashboard` | Não | `OWNER`, `ADMIN` | `authenticate` antes de `hasRole(OWNER, ADMIN)` no `dashboard.router.ts` (ordem obrigatória; `INFLUENCER` recebe 403) |

---

## 2. Isolamento Multi-Tenant Obrigatório

1. **Nível de Aplicação (`Application`):**
   - `authenticate` (`resolveUserAuth`) resolve `requestDomain = extractDomain(req)`, busca `application` no banco e rejeita com `403` se `payload.applicationId !== currentApp.id` ou se `user.enterprise.applicationId !== currentApp.id`.
2. **Nível de Empresa (`Enterprise`):**
   - Todos os services devem filtrar queries por `enterpriseId` vindo de `req.user!.enterpriseId`.
   - Ao negar acesso a recurso de outra empresa, prefira retornar `404` (padrão `deleteTokenInvite` e `findFirst({ where: { id, enterpriseId } })`) para não vazar IDs de outros tenants.
3. **Middleware `checkEnterprise` (`src/shared/middlewares/checkEnterprise.ts`)**: existe em `src/shared/middlewares/` para validar `params/query/x-enterprise-id` contra `req.user.enterpriseId`, mas atualmente as rotas utilizam `req.user!.enterpriseId` diretamente nos services.

---

## 3. Controles de Rede, Token e Cookies

- **JWT (`authenticate.ts` / `auth.service.ts`)**: algoritmo travado em `HS256` (`algorithms: ["HS256"]`), expiração `7d`, assinado com `env.JWT_SECRET` (mínimo 10 caracteres).
- **Autenticação silenciosa em fluxos públicos de métricas**: `isAuthenticatedByCookie(req)` (`authenticate.ts`) lê `kzn_auth_token` e retorna `true`/`false` sem lançar erro; usado em `/links/redirect/:categoryId` e `/influencers/public/:slug` para nunca contabilizar usuários autenticados.
- **Senhas**: `bcrypt.hash(..., 10)`. Nunca selecionar ou retornar `password` em endpoints.
- **CORS (`src/shared/security/cors.ts`)**: allowlist `[env.KZN_URL, env.IMPERIO_URL, env.ALECIO_URL]` com `credentials: true` e headers `["Content-Type", "Authorization"]`.
- **Helmet (`src/app.ts`)**: ativo com `contentSecurityPolicy: false`; `x-powered-by` desabilitado; `trust proxy` ativado quando `env.TRUST_PROXY` é truthy.
- **Rate Limiting (`src/shared/config/rateLimit.ts`)**: `authLimiter` limita a 10 requisições/minuto por IP em `/auth/login`, `/auth/register/enterprise` e `/token-invites/invite/:token/register` (HTTP `429`).
- **Cookies (`src/shared/utils/cookie.ts`)**: `kzn_auth_token` (`7d`), `kzn_visitor_id` (`1 ano`, deduplicação dos grupos) e `kzn_influencer_visitor_id` (`1 ano`, deduplicação dos influenciadores, independente) são `httpOnly: true`, `path: "/"`, `sameSite: "none" + secure: true` em `production` e `sameSite: "lax" + secure: false` fora de produção.

---

## 4. Proteções no Frontend (`biolink-kzn-front`)

- **`DashboardLayoutRoute`** bloqueia renderização até `useAuth` confirmar `user.role === "OWNER" || user.role === "ADMIN"`.
- **`DashboardLayout`** oculta o item `/dashboard/invitations` para `ADMIN`, e `invitations/page.tsx` faz `router.replace("/dashboard")` se `user?.role === "ADMIN"`.
- **`influencers/page.tsx`** passa `isOwner = user?.role === "OWNER"` para ocultar ações de edição/exclusão de `ADMIN`.
- **Atenção:** controles no frontend são apenas UX; toda autorização real deve sempre ser garantida no backend via `authenticate` + `hasRole` + filtro `enterpriseId`.
