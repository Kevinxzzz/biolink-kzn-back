---
name: kzn-frontend-architecture
description: >-
  Documenta a arquitetura real do frontend KZN (Next.js 16 App Router, React 19 +
  React Compiler, React Query, httpClient Axios, autenticação, permissões e SCSS Modules).
  Use ao criar ou modificar páginas, componentes, hooks ou serviços no biolink-kzn-front.
---

# KZN — Arquitetura do Frontend (`biolink-kzn-front`)

Localização: `C:\Users\Kevin Maravilha\Documents\work\biolink-kzn\biolink-kzn-front`  
Nota: Next.js 16 mantém `AGENTS.md` na raiz apontando para `node_modules/next/dist/docs/` — consulte os guias locais ao usar APIs específicas do Next 16 e **não remova** o bloco gerenciado pelo `next dev`.

---

## 1. Estrutura de Diretórios (`src/`)

```text
src/
├── app/
│   ├── layout.tsx                        # RootLayout (Inter font, data-theme="dark", QueryProvider, ToastContainer)
│   ├── globals.scss                      # CSS custom properties (--bg-*, --text-*, --accent-*, --border-*) e reset
│   ├── page.tsx / HomePage.tsx           # Landing page pública
│   ├── [slug]/page.tsx                   # Landing page pública atribuída a um influenciador
│   ├── politica-de-privacidade/ & termos-de-uso/
│   ├── (auth)/                           # login/, register/, register/company/, register/invite/[token]/
│   └── (dashboard)/dashboard/
│       ├── layout.tsx                    # DashboardLayoutRoute (guard de sessão/erros)
│       ├── page.tsx                      # Visão Geral (Analytics)
│       ├── links/page.tsx                # CRUD + drag-and-drop (@dnd-kit) + ativação
│       ├── categories/page.tsx           # CRUD de categorias
│       ├── influencers/page.tsx          # CRUD de influenciadores + controle isOwner
│       ├── invitations/page.tsx          # Convites (bloqueado para ADMIN)
│       └── settings/page.tsx             # Empresa (stub), Rotação Global e Perfil
├── components/
│   ├── ComponentsPage/<pagina>/          # Componentes específicos de cada rota
│   ├── layout/{AuthLayout,DashboardLayout,Header,Footer}/
│   ├── ui/                               # Button, Input, Select, SharedModal, ConfirmDialog, EmptyState, StatCard, Toast, Toggle, ThemeToggle, IPhoneTimerPicker, PublicCategoryModal
│   └── animations/                       # FadeIn, FloatingBackground
├── hooks/<dominio>/                      # Hooks React Query (queries e mutations)
├── service/                              # httpClient.ts + 1 service por recurso da API
├── lib/auth/{tokenStorage,authEvents}.ts # localStorage + EventTarget customizado ("auth:expired")
├── providers/QueryProvider.tsx           # QueryClient (staleTime: 60s, refetchOnWindowFocus: false)
├── types/                                # Contratos TS do frontend (*Type.ts)
├── styles/                               # _colors.scss, _tokens.scss, _typography.scss, _spacing.scss, _mixins.scss, _animations.scss
└── utils/slug.ts                         # generateSlug()
```

Alias configurado em `tsconfig.json`: `@/*` → `./src/*`.  
Redirects configurados em `next.config.ts`: `/categorias` e `/dashboard/categorias` → `/dashboard/categories`.

---

## 2. Fluxo HTTP, Sessão e Autenticação

- **`httpClient` (`src/service/httpClient.ts`)**:
  - `baseURL: process.env.NEXT_PUBLIC_API_URL`, `timeout: 15000`, `withCredentials: true` (essencial para cookies `kzn_auth_token`, `kzn_visitor_id` e `kzn_influencer_visitor_id` cross-origin).
  - Request interceptor injeta `Authorization: Bearer <token>` lido de `tokenStorage.getAccessToken()` (`localStorage` chave `biolink_access_token`).
  - Response interceptor converte erros Axios em `ApiError(message, statusCode, details, redirect)`. Em `401`, dispara `dispatchAuthExpired()` com debounce `isRedirecting` (2s).
- **`useAuth` (`src/hooks/auth/useAuth.ts`)**:
  - Query `["auth", "me"]` com `enabled: !!token`, `retry: false`, `staleTime: 5 min`.
  - Ouve `onAuthExpired` para remover token do `localStorage` e setar `queryClient.setQueryData(["auth", "me"], null)` sem causar loop de refetch.
  - `isAuthenticated = !!user && (user.role === "OWNER" || user.role === "ADMIN")`.
- **`DashboardLayoutRoute` (`src/app/(dashboard)/dashboard/layout.tsx`)**:
  - Se erro `!== 401` e `!== 403` (ex.: `500` ou offline), **não desloga**; exibe tela de reconexão.
  - Se `403` com `error.redirect`, faz `apiLogout()`, limpa token e redireciona para `error.redirect`.
  - Se não autenticado (`401`/sem token), faz `apiLogout()`, limpa token e redireciona para `/login`.

---

## 3. Gerenciamento de Estado, UI e Estilos

- **Server State**: TanStack React Query (`useQuery` / `useMutation`) encapsulado em `src/hooks/<dominio>/`. Mutations invalidam a `queryKey` correspondente em `onSuccess` (ver detalhes de contratos em [kzn-api-contracts](../kzn-api-contracts/SKILL.md)).
- **Client State**: `useState` local para modais, formulários e feedback otimista (ex.: `localLinks` no drag-and-drop de `links/page.tsx`); `toast` store global (`src/components/ui/Toast/toastStore.ts`).
- **Estilos**: SCSS Modules (`*.module.scss`) consumindo tokens de `src/styles/` e variáveis CSS definidas em `src/app/globals.scss` (`data-theme="dark"` padrão / `data-theme="light"` alternado por `ThemeToggle`).
- **React Compiler ativo (`reactCompiler: true` em `next.config.ts`)**: evite mutações diretas de props/objetos em render e siga as regras do React.
