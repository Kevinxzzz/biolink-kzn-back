---
title: Multi-Tenancy, Autenticação, Empresas, Usuários, Roles e Convites
---

# Multi-Tenancy, Autenticação, Empresas, Usuários, Roles e Convites

## 1. Objetivo da Funcionalidade
Garantir isolamento total de dados por aplicação/domínio (`Application`) e por empresa (`Enterprise`), controlando cadastro de empresas, autenticação por JWT + cookie `HttpOnly`, hierarquia de papéis (`OWNER`, `ADMIN`) e ingresso de novos administradores via tokens de convite (`EnterpriseTokenInvite`).

## 2. Conceitos Envolvidos
- **`Application`**: tenant de borda identificado pelo domínio da requisição (`domain` único).
- **`Enterprise`**: empresa vinculada `1:1` a uma `Application` (`applicationId` `@unique`).
- **`User`**: operador administrativo vinculado a uma `Enterprise` e a uma `Role`.
- **`UserRole`**: enum `OWNER` | `ADMIN`.
- **`EnterpriseTokenInvite` / `UserTokenInvite`**: convite com expiração e limite opcional de usos para cadastro de usuários `ADMIN`.
- **`AccountType`**: `"USER"` | `"INFLUENCER"` no payload do JWT.

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** Toda operação autenticada e toda consulta pública baseada em domínio é escopada pela `Application` resolvida via `extractDomain(req)` (`Origin` → `X-Forwarded-Host` → `req.hostname`) e normalizada com `normalizeDomain`.
- **[REGRA CONFIRMADA]** No login (`POST /auth/login`), o usuário é buscado filtrando simultaneamente `email` e `enterprise.applicationId === application.id`. Se `user.enterprise.applicationId` divergir da `Application` da requisição, o acesso é bloqueado com HTTP `403`.
- **[REGRA CONFIRMADA]** O cadastro de empresa (`POST /auth/register/enterprise`) cria atomicamente a `Enterprise` e o primeiro `User` com papel `OWNER`.
- **[COMPORTAMENTO NO CÓDIGO][REGRA CONFIRMADA]** `registerEnterprise` bloqueia novos cadastros quando `countEnterprise > 2` (máximo de 3 empresas no banco: `KZN`, `ALECIO`, `IMPERIO`), retornando HTTP `409`. Uso isso apenas por segurança para evitar que outras empresas sejam cadastradas por outros usuários. O sistema é multi-tenant, mas não é um saas eu mesmo cadastro manualmente empresa para os meus clientes. 
- **[REGRA CONFIRMADA]** A unicidade de e-mail de usuário (`user`) é escopada por empresa (`@@unique([email, enterpriseId])`): `createUserValidationAndHash` valida `{ email, enterpriseId }` (no cadastro via convite) e `registerEnterprise` permite o mesmo e-mail de usuário em empresas/aplicações diferentes.
- **[REGRA CONFIRMADA]** Apenas usuários `OWNER` podem criar, listar e excluir tokens de convite (`POST/GET/DELETE /token-invites`).
- **[REGRA CONFIRMADA]** Usuários registrados via token de convite (`POST /token-invites/invite/:token/register`) recebem automaticamente o papel `ADMIN`.
- **[REGRA CONFIRMADA]** Tokens de convite respeitam `expiresAt` e `maxUses` (opcional/nulo = ilimitado). O consumo de uso é protegido por lock pessimista (`FOR UPDATE`) para evitar ultrapassar `maxUses` sob concorrência.
- **[REGRA CONFIRMADA]** `deleteTokenInvite` retorna HTTP `404` mesmo quando o convite existe em outra empresa, para não vazar existência de recursos cross-tenant.
- **[REGRA CONFIRMADA]** `resolveUserAuth`, `getAuthenticatedUser` e `onlyInfluencers` suportam `accountType === "INFLUENCER"`, porém não existe endpoint de login para influenciadores nem preenchimento de `password` no CRUD de influenciadores, pois ainda não uso esta funcionalidade no projeto. Deixei apenas escalável para isto.

## 4. Comportamentos Esperados
- **`POST /auth/login`**: valida Zod, autentica com `bcrypt.compare`, gera JWT `HS256` (`expiresIn: "7d"`, payload `{ sub, accountType: "USER", role, applicationId }`), define cookie `kzn_auth_token` (`setAuthCookie`) e retorna `{ token }` no body.
- **`GET /auth/me`**: retorna dados de usuário/empresa/domínio (`name`, `email`, `role`, `enterprise`, `application`).
- **`POST /auth/logout`**: limpa o cookie `kzn_auth_token` (`clearAuthCookie`) mantendo atributos espelhados (`httpOnly`, `secure`, `sameSite`, `path: "/"`). No frontend, o cliente limpa também o `localStorage`.
- **`GET /token-invites`**: calcula dinamicamente status `ATIVO`, `EXPIRADO` (`now > expiresAt`) ou `ESGOTADO` (`maxUses !== null && uses >= maxUses`) e monta `link: https://${domain}/register/invite/${token}`.
- **Frontend (`DashboardLayoutRoute` + `DashboardLayout`)**:
  - `useAuth` considera autenticado apenas `!!user && (user.role === "OWNER" || user.role === "ADMIN")`.
  - Em `401` ou `403`, remove `biolink_access_token` do `localStorage`, chama `apiLogout()` e redireciona para `/login` (ou `error.redirect` se fornecido). Em erros `5xx` ou falha de rede, mantém sessão e exibe botão de tentar novamente.
  - Usuários `ADMIN` não veem o item `"Tokens de convite"` na sidebar e são redirecionados para `/dashboard` se acessarem `/dashboard/invitations`.

## 5. Exceções
- Domínio ausente na requisição ou não cadastrado em `application`: HTTP `403`.
- E-mail ou senha inválidos no login: HTTP `401`.
- Token JWT ausente, malformado ou expirado: HTTP `401`.
- `applicationId` do token diferente da `Application` do domínio da requisição: HTTP `403`.
- Conflito de e-mail ou telefone na criação de empresa/usuário: HTTP `409`.
- Convite inexistente: HTTP `404`; expirado ou esgotado: HTTP `403`.

## 6. Restrições
- **[REGRA CONFIRMADA]** Rate limiting (`authLimiter`: 10 req/min) aplicado em `POST /auth/register/enterprise`, `POST /auth/login` e `POST /token-invites/invite/:token/register`.
- **[REGRA CONFIRMADA]** Senhas têm mínimo de 6 caracteres (`auth.zod.ts`, `tokenInvite.zod.ts`) e hash `bcrypt` com custo `10`.
- **[DECISÃO ARQUITETURAL]** Autenticação dupla no frontend: `Authorization: Bearer <token>` via interceptor Axios (`tokenStorage`) para chamadas de API + cookie `HttpOnly` `kzn_auth_token` (`withCredentials: true`) para que navegações diretas (ex.: `window.location.assign` no redirect de links) identifiquem usuários logados.

## 7. Relacionamentos com Outras Funcionalidades
- **Rastreamento de cliques (`links.controller.ts:redirect`)**: lê `kzn_auth_token` e chama `resolveUserAuth` para impedir contagem de cliques de usuários autenticados.
- **Influenciadores / Links / Categorias / Agendamentos**: dependem de `req.user.enterpriseId` e `hasRole(OWNER, ADMIN)`.

## 8. Fluxo de Execução (E2E)
1. **Login**: Usuário envia credenciais na página `(auth)/login` → `authService.login` (`withCredentials: true`) → `POST /auth/login` → valida domínio e `enterprise` → emite JWT + cookie `kzn_auth_token` → frontend salva token em `localStorage` (`biolink_access_token`) e redireciona para `/dashboard`.
2. **Proteção de rota no Dashboard**: `DashboardLayoutRoute` executa `useAuth` (`GET /auth/me`) → `authenticate` valida Bearer + domínio → retorna usuário/role → libera renderização.
3. **Convite**: `OWNER` gera convite em `/dashboard/invitations` → `POST /token-invites` → envia link `/register/invite/[token]` → convidado valida em `GET /token-invites/invite/:token/validate` → submete `POST /token-invites/invite/:token/register` → transação trava convite (`FOR UPDATE`) e cria `User` com role `ADMIN`.

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/auth/{auth.router,auth.controller,auth.service,auth.spec}.ts`
  - `src/modules/tokenInvite/{tokenInvite.router,tokenInvite.controller,tokenInvite.service,tokenInvite.spec}.ts`
  - `src/shared/middlewares/{authenticate,hasRole,onlyUsers,onlyInfluencers,checkEnterprise}.ts`
  - `src/shared/utils/{domain,cookie}.ts`, `src/shared/zod/{auth,tokenInvite}.zod.ts`, `src/shared/types/{auth.type,token}.ts`
- **Frontend (`biolink-kzn-front`):**
  - `src/service/{httpClient,authService,enterpriseService,invitationService}.ts`
  - `src/lib/auth/{tokenStorage,authEvents}.ts`
  - `src/hooks/auth/{useAuth,useLogin,useInviteToken,useRegisterCompany,useRegisterInvite}.ts`
  - `src/hooks/invitation/useInvitations.ts`
  - `src/app/(auth)/**`, `src/app/(dashboard)/dashboard/layout.tsx`, `src/app/(dashboard)/dashboard/invitations/page.tsx`, `src/components/layout/DashboardLayout/DashboardLayout.tsx`

## 10. Endpoints Relacionados
- `POST /auth/register/enterprise`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`
- `POST /token-invites`, `GET /token-invites`, `DELETE /token-invites/:id`
- `GET /token-invites/invite/:token/validate`, `POST /token-invites/invite/:token/register`

## 11. Models e Relacionamentos Envolvidos
- `application` (1:1 `enterprise`)
- `enterprise` (1:N `user`, 1:N `enterpriseTokenInvite`)
- `role` (`OWNER`, `ADMIN`, 1:N `user`)
- `user` (N:1 `enterprise`, N:1 `role`, 1:N `enterpriseTokenInvite`, 1:N `userTokenInvite`)
- `enterpriseTokenInvite` (N:1 `enterprise`, N:1 `user`, 1:N `userTokenInvite`)
- `userTokenInvite` (N:1 `enterpriseTokenInvite`, N:1 `user`)

## 12. Testes Existentes
- `src/modules/auth/auth.spec.ts` (unitário com mocks)
- `src/modules/tokenInvite/tokenInvite.spec.ts` (unitário com mocks)
- `src/shared/middlewares/middlewares.spec.ts` (unitário de `authenticate`, `hasRole`, `checkEnterprise`, `onlyUsers`, `onlyInfluencers`)
- `src/shared/utils/domain.spec.ts`
- `src/tests/cookie.integration.spec.ts` (integração de logout e comportamento de cookie autenticado no redirect)

## 13. Cuidados ao Realizar Alterações
- Sempre derivar `enterpriseId` de `req.user!.enterpriseId`, nunca confiar em `enterpriseId` enviado no body.
- Ao alterar atributos de `setAuthCookie`, espelhar exatamente os mesmos atributos em `clearAuthCookie`, senão o navegador não remove o cookie no logout.
- Não quebrar a tradução de mensagens de erro feita no frontend em `enterpriseService.ts:validateToken` (que inspeciona `"expirou"`, `"limite"`, `"máximo de usos"`, `"não encontrado"` e status `404`).
- Atenção à discrepância entre `auth.service.ts` (`applicationId` no `TokenPayload`) e `src/tests/cookie.integration.spec.ts` (testes que assinam tokens manualmente devem incluir `applicationId` válido).
