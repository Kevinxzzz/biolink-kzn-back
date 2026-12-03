---
title: Influenciadores e Identificadores Públicos
---

# Influenciadores e Identificadores Públicos

## 1. Objetivo da Funcionalidade
Permitir que empresas cadastrem e gerenciem influenciadores parceiros com links personalizados (`/[slug]`), rastreando o total de acessos atribuídos a cada influenciador e validando publicamente o `slug` na landing page da empresa.

## 2. Conceitos Envolvidos
- **`influencer`**: entidade vinculada a uma `enterprise`.
- **`slug`**: identificador amigável em URL (`^[a-z0-9-]+$`), único por empresa.
- **`personalUrl`**: URL pública montada no backend como `${baseUrl}/${slug}`.
- **`counterEntries`**: contador consolidado de **acessos à página pública** do influenciador no PostgreSQL, somado em tempo real aos acessos pendentes do Redis (`influencer_clicks:${enterpriseId}:${influencerId}`).
- **`kzn_influencer_visitor_id`**: cookie `HttpOnly` persistente (1 ano), **exclusiva** da deduplicação de acessos aos influenciadores, com payload Base64 `{ id: uuid, influencers: Record<influencerId, timestampMs> }`. Independente de `kzn_visitor_id` (grupos).
- **`influencerPlatformUrl` / `platform`**: tabelas no schema para redes sociais (`TIKTOK`, `INSTAGRAM`, `YOUTUBE`).

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** `slug`, `email` (quando informado) e `personalUrl` são únicos dentro da mesma empresa (`@@unique([slug, enterpriseId])`, `@@unique([email, enterpriseId])`, `@@unique([personalUrl, enterpriseId])`), permitindo o mesmo `slug` em empresas diferentes.
- **[REGRA CONFIRMADA]** Permissões de endpoint: `OWNER` e `ADMIN` podem criar, listar e buscar por ID; **apenas `OWNER`** pode atualizar (`PATCH`) e excluir (`DELETE`) influenciadores.
- **[REGRA CONFIRMADA]** Na leitura (`GET /influencers` e `GET /influencers/:id`), `counterEntries` retornado é `PG.counterEntries + Redis(influencer_clicks:${enterpriseId}:${influencerId})`.
- **[REGRA CONFIRMADA]** A consulta pública (`GET /influencers/public/:slug`) filtra pelo `slug` e pelo `applicationId` correspondente ao domínio da requisição (`extractDomain`). Não expõe `email`, `counterEntries` nem `enterpriseId` (usado apenas internamente para compor a chave Redis).
- **[REGRA CONFIRMADA]** **Momento da contabilização:** o acesso do influenciador é contabilizado quando o visitante acessa a página pública `/[slug]` (chamada `GET /influencers/public/:slug` feita pela página), independentemente de clicar em algum grupo. O redirect para grupos (`/links/redirect/:categoryId`) **não** incrementa a métrica do influenciador.
- **[REGRA CONFIRMADA]** **Deduplicação por navegador e por influenciador:** cada navegador contabiliza no máximo 1 acesso por influenciador a cada **30 dias** (mesma janela dos grupos), registrado por `influencerId` (trocar o `slug` não reinicia a deduplicação). Acessar influenciadores diferentes contabiliza cada um de forma independente. A cookie guarda no máximo **20** influenciadores (descarta o acesso mais antigo) e timestamps inválidos/futuros/expirados são limpos passivamente.
- **[REGRA CONFIRMADA]** **Usuários autenticados não são contabilizados:** `isAuthenticatedByCookie` (cookie `kzn_auth_token` + `resolveUserAuth`, silencioso) → não incrementa, não lê nem grava `kzn_influencer_visitor_id`. Token ausente/inválido é tratado como visitante.
- **[REGRA CONFIRMADA]** **Resiliência:** se o `redis.incr` falhar, o erro é logado, a página responde `200` normalmente e o acesso **não** é marcado na cookie (a próxima visita tenta contabilizar novamente). Slug inexistente (`404`) ou domínio inválido (`403`) não contabilizam.
- **[DECISÃO ARQUITETURAL]** Requisições simultâneas do mesmo navegador antes da cookie ser gravada contabilizam individualmente (sem trava `SET NX` por visitante), mesma limitação aceita para os grupos (`src/tests/cookie.integration.spec.ts`).
- **[COMPORTAMENTO NO CÓDIGO]** Na criação e atualização com troca de `slug`, `personalUrl` é gerado no backend usando `extractBaseUrl(req)` (prioriza header `Origin`, fallback para `${req.protocol}://${host}`).
- **[COMPORTAMENTO NO CÓDIGO]** Se o Redis falhar durante a leitura (`getInfluencers` ou `getInfluencerById`), o erro é apenas logado e o serviço retorna o valor do PostgreSQL sem derrubar a listagem.
- **[REGRA CONFIRMADA]** As tabelas `platform` e `influencer_platform_url` existem no `prisma/schema.prisma` e são populadas nas seeds (`TIKTOK`, `INSTAGRAM`, `YOUTUBE`), mas não possuem endpoints ou UI implementados atualmente.
- **[REGRA CONFIRMADA]** O frontend possui `src/utils/slug.ts` (`generateSlug`), porém `CreateInfluencerModal.tsx` e `EditInfluencerModal.tsx` atualmente permitem edição direta de `slug` em input de texto (e não enviam `email` nem `urlImgProfile` na UI atual).

## 4. Comportamentos Esperados
- **Listagem (`/dashboard/influencers`)**: exibe cards com nome, e-mail (se houver), `personalUrl` copiável e `counterEntries`. Botões de editar e excluir são exibidos somente quando `user?.role === "OWNER"`.
- **Página pública `/[slug]` (`biolink-kzn-front/src/app/[slug]/page.tsx`)**:
  - Renderiza `<HomePage influencerSlug={slug} />`;
  - Dispara `usePublicInfluencer(slug)` → `GET /influencers/public/:slug` (`withCredentials: true`), que **contabiliza o acesso** e pode responder com `Set-Cookie: kzn_influencer_visitor_id`;
  - Se retornar `404`, exibe `<InfluencerNotFound />`;
  - Se válido, o CTA da página abre `<CategorySelectionModal influencerSlug={slug} />`, que redireciona o visitante para `/links/redirect/:categoryId?influencer=${slug}` (o `?influencer` é ignorado pelo backend; o clique conta apenas para o grupo).

## 5. Exceções
- `slug` duplicado, `email` duplicado ou `personalUrl` duplicada na mesma empresa: HTTP `409`.
- Influenciador não encontrado ou pertencente a outra empresa: HTTP `404`.
- Domínio não identificado na rota pública: HTTP `403`.
- Usuário `ADMIN` tentando `PATCH` ou `DELETE`: HTTP `403`.

## 6. Restrições
- `name`: 1–100 chars; `slug`: 1–100 chars matching `/^[a-z0-9-]+$/`; `email` e `urlImgProfile` opcionais/nullable (`influencer.zod.ts`, `.strict()`).
- Deletar um influenciador dispara `onDelete: Cascade` em `influencerCountDailyClicks` e `influencerPlatformUrl`; chaves órfãs no Redis (`influencer_clicks:*`) são limpas no próximo ciclo de `consolidateInfluencerClicks`.

## 7. Relacionamentos com Outras Funcionalidades
- **Rastreamento de acessos**: `influencer.service.ts:getPublicInfluencerBySlug` incrementa `influencer_clicks:${enterpriseId}:${influencer.id}` (com o `enterpriseId` do próprio influenciador resolvido pelo domínio). A métrica de cliques dos grupos (`processClickAndRedirect`) é independente e não toca essa chave.
- **Cron de consolidação**: `consolidateInfluencerClicks` (a cada 20 min) soma Redis em `influencer.counterEntries` e `influencerCountDailyClicks`.
- **Dashboard**: `topInfluencers` e `influencerEvolution` combinam `influencerCountDailyClicks` + Redis.

## 8. Fluxo de Execução (E2E)
1. **Cadastro**: Usuário autenticado (`OWNER`/`ADMIN`) cria influenciador no modal → `POST /influencers` → backend valida unicidade na empresa, gera `personalUrl` e grava no PG com `counterEntries = 0`.
2. **Acesso do visitante via influenciador**: Visitante acessa `https://<dominio>/<slug>` → página chama `GET /influencers/public/:slug` → controller verifica autenticação (`isAuthenticatedByCookie`) e lê `kzn_influencer_visitor_id` → service valida o slug no tenant do domínio e, se o acesso for inédito nos últimos 30 dias, executa `INCR influencer_clicks:*` e devolve o payload atualizado → controller grava a cookie e responde `200 { data }` → `cronIncrement` consolida periodicamente no PG.
3. **Clique em grupo a partir da página**: visitante escolhe categoria → `/links/redirect/:categoryId?influencer=<slug>` → backend contabiliza **apenas** o clique da categoria (ver [click-tracking-and-dedup.md](./click-tracking-and-dedup.md)).

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/influencer/{influencer.router,influencer.controller,influencer.service,influencer.spec}.ts`
  - `src/shared/zod/influencer.zod.ts`, `src/shared/utils/domain.ts` (`extractDomain`, `extractBaseUrl`)
  - `src/shared/utils/cookie.ts` (`readInfluencerVisitorCookie`, `parseInfluencerVisitorPayload`, `setInfluencerVisitorCookie`), `src/shared/middlewares/authenticate.ts` (`isAuthenticatedByCookie`)
- **Frontend (`biolink-kzn-front`):**
  - `src/app/[slug]/page.tsx`, `src/app/HomePage.tsx`
  - `src/app/(dashboard)/dashboard/influencers/page.tsx`
  - `src/components/ComponentsPage/influencersPage/{CreateInfluencerModal,EditInfluencerModal,InfluencerCard,InfluencersHeader}.tsx`
  - `src/components/ComponentsPage/homePage/{CategorySelectionModal,InfluencerNotFound}/index.tsx`
  - `src/hooks/influencer/{useInfluencers,useInfluencerMutations}.ts`
  - `src/service/influencerService.ts`, `src/types/influencerType.ts`, `src/utils/slug.ts`

## 10. Endpoints Relacionados
- Público: `GET /influencers/public/:slug` (contabiliza o acesso; lê `kzn_auth_token` e `kzn_influencer_visitor_id`)
- Privados (`OWNER` | `ADMIN`): `POST /influencers`, `GET /influencers`, `GET /influencers/:id`
- Privados (`OWNER` apenas): `PATCH /influencers/:id`, `DELETE /influencers/:id`

## 11. Models e Relacionamentos Envolvidos
- `influencer` (N:1 `enterprise`, 1:N `influencerPlatformUrl`, 1:N `influencerCountDailyClicks`)
- `platform` (1:N `influencerPlatformUrl`)
- `influencerPlatformUrl` (N:1 `influencer`, N:1 `platform`)
- `influencerCountDailyClicks` (N:1 `influencer`)

## 12. Testes Existentes
- `src/modules/influencer/influencer.spec.ts` (unitário com mocks de Prisma e Redis, incluindo contabilização e deduplicação de acessos)
- `src/shared/utils/cookie.spec.ts` (parse/validação e atributos da cookie `kzn_influencer_visitor_id`)
- `src/modules/dashboard/dashboard.spec.ts` (integração de métricas de influenciador)
- `src/tests/cookie.integration.spec.ts` (fluxo HTTP da página pública: deduplicação, influenciadores independentes, autenticados, independência das cookies e redirect sem dupla contagem)

## 13. Cuidados ao Realizar Alterações
- Ao alterar `updateInfluencer` para permitir mudança de `slug`, lembre-se de atualizar `personalUrl` junto (como já é feito) e verificar impacto no cache do frontend (`queryKey: ["influencers"]`).
- Nunca remover o filtro por `applicationId` do domínio na busca pública por `slug` nem derivar o `enterpriseId` da chave Redis de outra fonte que não o próprio influenciador encontrado, para evitar atribuição cross-tenant entre empresas com o mesmo `slug`.
- A métrica de acessos do influenciador é contabilizada exclusivamente na página pública: não reintroduza incremento de `influencer_clicks` no redirect e não reutilize `kzn_visitor_id` para deduplicar influenciadores.
- Caso implemente login próprio de influenciador no futuro, respeite as assinaturas já previstas em `authenticate.ts` e `auth.service.ts`.
