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
- **`counterEntries`**: contador consolidado de acessos do influenciador no PostgreSQL, somado em tempo real aos cliques pendentes do Redis.
- **`influencerPlatformUrl` / `platform`**: tabelas no schema para redes sociais (`TIKTOK`, `INSTAGRAM`, `YOUTUBE`).

## 3. Regras de Negócio
- **[REGRA CONFIRMADA]** `slug`, `email` (quando informado) e `personalUrl` são únicos dentro da mesma empresa (`@@unique([slug, enterpriseId])`, `@@unique([email, enterpriseId])`, `@@unique([personalUrl, enterpriseId])`), permitindo o mesmo `slug` em empresas diferentes.
- **[REGRA CONFIRMADA]** Permissões de endpoint: `OWNER` e `ADMIN` podem criar, listar e buscar por ID; **apenas `OWNER`** pode atualizar (`PATCH`) e excluir (`DELETE`) influenciadores.
- **[REGRA CONFIRMADA]** Na leitura (`GET /influencers` e `GET /influencers/:id`), `counterEntries` retornado é `PG.counterEntries + Redis(influencer_clicks:${enterpriseId}:${influencerId})`.
- **[REGRA CONFIRMADA]** A consulta pública (`GET /influencers/public/:slug`) filtra pelo `slug` e pelo `applicationId` correspondente ao domínio da requisição (`extractDomain`). Não expõe `email` nem `counterEntries`.
- **[COMPORTAMENTO NO CÓDIGO]** Na criação e atualização com troca de `slug`, `personalUrl` é gerado no backend usando `extractBaseUrl(req)` (prioriza header `Origin`, fallback para `${req.protocol}://${host}`).
- **[COMPORTAMENTO NO CÓDIGO]** Se o Redis falhar durante a leitura (`getInfluencers` ou `getInfluencerById`), o erro é apenas logado e o serviço retorna o valor do PostgreSQL sem derrubar a listagem.
- **[REGRA CONFIRMADA]** As tabelas `platform` e `influencer_platform_url` existem no `prisma/schema.prisma` e são populadas nas seeds (`TIKTOK`, `INSTAGRAM`, `YOUTUBE`), mas não possuem endpoints ou UI implementados atualmente.
- **[REGRA CONFIRMADA]** O frontend possui `src/utils/slug.ts` (`generateSlug`), porém `CreateInfluencerModal.tsx` e `EditInfluencerModal.tsx` atualmente permitem edição direta de `slug` em input de texto (e não enviam `email` nem `urlImgProfile` na UI atual).

## 4. Comportamentos Esperados
- **Listagem (`/dashboard/influencers`)**: exibe cards com nome, e-mail (se houver), `personalUrl` copiável e `counterEntries`. Botões de editar e excluir são exibidos somente quando `user?.role === "OWNER"`.
- **Página pública `/[slug]` (`biolink-kzn-front/src/app/[slug]/page.tsx`)**:
  - Renderiza `<HomePage influencerSlug={slug} />`;
  - Dispara `usePublicInfluencer(slug)` → `GET /influencers/public/:slug`;
  - Se retornar `404`, exibe `<InfluencerNotFound />`;
  - Se válido, o CTA da página abre `<CategorySelectionModal influencerSlug={slug} />`, que redireciona o visitante para `/links/redirect/:categoryId?influencer=${slug}`.

## 5. Exceções
- `slug` duplicado, `email` duplicado ou `personalUrl` duplicada na mesma empresa: HTTP `409`.
- Influenciador não encontrado ou pertencente a outra empresa: HTTP `404`.
- Domínio não identificado na rota pública: HTTP `403`.
- Usuário `ADMIN` tentando `PATCH` ou `DELETE`: HTTP `403`.

## 6. Restrições
- `name`: 1–100 chars; `slug`: 1–100 chars matching `/^[a-z0-9-]+$/`; `email` e `urlImgProfile` opcionais/nullable (`influencer.zod.ts`, `.strict()`).
- Deletar um influenciador dispara `onDelete: Cascade` em `influencerCountDailyClicks` e `influencerPlatformUrl`; chaves órfãs no Redis (`influencer_clicks:*`) são limpas no próximo ciclo de `consolidateInfluencerClicks`.

## 7. Relacionamentos com Outras Funcionalidades
- **Rastreamento de cliques**: `processClickAndRedirect` recebe `influencerSlug`, valida pertencimento ao `enterpriseId` da categoria e incrementa `influencer_clicks:${enterpriseId}:${influencer.id}`.
- **Cron de consolidação**: `consolidateInfluencerClicks` (a cada 20 min) soma Redis em `influencer.counterEntries` e `influencerCountDailyClicks`.
- **Dashboard**: `topInfluencers` e `influencerEvolution` combinam `influencerCountDailyClicks` + Redis.

## 8. Fluxo de Execução (E2E)
1. **Cadastro**: Usuário autenticado (`OWNER`/`ADMIN`) cria influenciador no modal → `POST /influencers` → backend valida unicidade na empresa, gera `personalUrl` e grava no PG com `counterEntries = 0`.
2. **Acesso do visitante via influenciador**: Visitante acessa `https://<dominio>/<slug>` → Next.js valida `GET /influencers/public/:slug` → visitante escolhe categoria → navega para `/links/redirect/:categoryId?influencer=<slug>` → backend contabiliza categoria e influenciador no Redis → `cronIncrement` consolida periodicamente no PG.

## 9. Arquivos Envolvidos
- **Backend:**
  - `src/modules/influencer/{influencer.router,influencer.controller,influencer.service,influencer.spec}.ts`
  - `src/shared/zod/influencer.zod.ts`, `src/shared/utils/domain.ts` (`extractDomain`, `extractBaseUrl`)
- **Frontend (`biolink-kzn-front`):**
  - `src/app/[slug]/page.tsx`, `src/app/HomePage.tsx`
  - `src/app/(dashboard)/dashboard/influencers/page.tsx`
  - `src/components/ComponentsPage/influencersPage/{CreateInfluencerModal,EditInfluencerModal,InfluencerCard,InfluencersHeader}.tsx`
  - `src/components/ComponentsPage/homePage/{CategorySelectionModal,InfluencerNotFound}/index.tsx`
  - `src/hooks/influencer/{useInfluencers,useInfluencerMutations}.ts`
  - `src/service/influencerService.ts`, `src/types/influencerType.ts`, `src/utils/slug.ts`

## 10. Endpoints Relacionados
- Público: `GET /influencers/public/:slug`
- Privados (`OWNER` | `ADMIN`): `POST /influencers`, `GET /influencers`, `GET /influencers/:id`
- Privados (`OWNER` apenas): `PATCH /influencers/:id`, `DELETE /influencers/:id`

## 11. Models e Relacionamentos Envolvidos
- `influencer` (N:1 `enterprise`, 1:N `influencerPlatformUrl`, 1:N `influencerCountDailyClicks`)
- `platform` (1:N `influencerPlatformUrl`)
- `influencerPlatformUrl` (N:1 `influencer`, N:1 `platform`)
- `influencerCountDailyClicks` (N:1 `influencer`)

## 12. Testes Existentes
- `src/modules/influencer/influencer.spec.ts` (unitário com mocks de Prisma e Redis)
- `src/modules/dashboard/dashboard.spec.ts` (integração de métricas de influenciador)
- `src/tests/cookie.integration.spec.ts` (fluxo HTTP de redirect com `?influencer=<slug>`)

## 13. Cuidados ao Realizar Alterações
- Ao alterar `updateInfluencer` para permitir mudança de `slug`, lembre-se de atualizar `personalUrl` junto (como já é feito) e verificar impacto no cache do frontend (`queryKey: ["influencers"]`).
- Nunca remover o filtro `enterpriseId` na busca por `slug` em `processClickAndRedirect`, para evitar atribuição de cliques cross-tenant entre empresas com o mesmo `slug`.
- Caso implemente login próprio de influenciador no futuro, respeite as assinaturas já previstas em `authenticate.ts` e `auth.service.ts`.
