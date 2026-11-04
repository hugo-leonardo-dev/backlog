# 🚀 Release na Vercel — GameNexus

> **Data:** 04/11/2026
> **Escopo:** modelo de build, variáveis de ambiente e migrations no alvo Vercel.
> **Relacionado:** `docs/09-problems-audit.md` (itens C48–C55).

---

## 1. Modelo de deploy

| Etapa | Onde roda | O que faz |
|---|---|---|
| Build | Vercel | `prisma generate && next build` |
| Migrations | GitHub Actions (`migrate.yml`) | `prisma migrate deploy` |
| Runtime | Vercel (serverless) | Next.js + Prisma via `pg` adapter |
| Cron de preços | Vercel Cron (`vercel.json`) | `GET /api/cron/update-prices` |

**Regra principal:** o build **não** toca no banco e **não** aplica migrations.
Isso evita que um Preview Deploy migre o banco de produção e permite build sem
credencial de banco.

---

## 2. Variáveis de ambiente na Vercel

Configurar em **Project → Settings → Environment Variables**, em
**Production** e **Preview** (com valores diferentes quando fizer sentido).

| Variável | Obrigatória | Observação |
|---|---|---|
| `DATABASE_URL` | ✅ | Connection string do pooler (porta 6543 no Supabase) |
| `DIRECT_URL` | ✅ | Conexão direta (porta 5432). Usada pelo CLI/migrations |
| `AUTH_SECRET` | ✅ | Segredo do Auth.js. Nunca reutilizar o de desenvolvimento |
| `AUTH_DISCORD_ID` | ✅ | Discord Developer Portal |
| `AUTH_DISCORD_SECRET` | ✅ | Discord Developer Portal |
| `NEXTAUTH_URL` | ✅ | URL pública do deploy (ex.: `https://gamenexus.vercel.app`) |
| `STEAM_API_KEY` | ⚠️ | Necessária para login/perfil Steam |
| `CRON_SECRET` | ⚠️ | Necessária para os endpoints de cron |
| `STEAM_OPENID_REALM` | ❌ | Padrão derivado de `NEXTAUTH_URL` |
| `STEAM_OPENID_RETURN_URL` | ❌ | Padrão derivado de `NEXTAUTH_URL` |

> `DIRECT_URL` também é necessária no ambiente de **build** apenas porque o
> `postinstall` roda `prisma generate`. Se ela faltar, o CLI cai para
> `DATABASE_URL` (ver `prisma.config.ts`).

> ⚠️ **`vercel env pull` e valores sensíveis:** ao puxar variáveis de produção
> para `.env.local`, a Vercel pode gravar variáveis marcadas como sensíveis com
> o literal `[SENSITIVE]`. Isso quebra `next build`/`next dev` quando a variável
> é uma URL (ex.: `NEXTAUTH_URL="[SENSITIVE]"` → `TypeError: Invalid URL`).
> Substitua esses valores localmente por um valor válido (ex.:
> `NEXTAUTH_URL="http://localhost:3000"`) antes de rodar o projeto.

---

## 3. Migrations

### Automático (recomendado)

`.github/workflows/migrate.yml` roda quando:

- há push em `main` que altere `prisma/**`; ou
- o workflow é disparado manualmente (**Run workflow**).

Secrets necessárias no GitHub (**Settings → Secrets → Actions**):

| Secret | Valor |
|---|---|
| `DATABASE_URL` | A mesma do runtime |
| `DIRECT_URL` | Conexão direta, porta 5432 |

O workflow executa `npx prisma validate` → `npm run db:migrate` →
`npx prisma migrate status`, com `concurrency: db-migrate` para impedir
execuções simultâneas.

### Manual (fallback)

```bash
DIRECT_URL="postgresql://..." npm run db:migrate
```

Nunca rode `migrate deploy` apontando para o pooler (porta 6543): use a conexão
direta.

---

## 4. Ordem de um deploy

1. Abrir PR → CI (`ci.yml`) roda typecheck, testes e build.
2. Merge em `main` → Vercel builda e publica.
3. Se `prisma/**` mudou → `migrate.yml` aplica as migrations.

Migrations devem ser **retrocompatíveis** (expand/contract), porque a Vercel
pode manter duas versões do app ativas durante o rollout.

### Migrations de dados que dependem do código novo

O backfill de posição (`20261104120000_position_invariant`) é um caso especial:
enquanto o app antigo estiver no ar, ele continua criando jogos com
`position = 0`. Se a migration rodar antes do deploy do código novo, um jogo
adicionado nesse intervalo pode ficar duplicado em `position = 0` até o próximo
move/delete.

Ordem recomendada, em **dois pushes**:

1. **Push 1 — código:** `src/**`, testes e docs. A Vercel publica o app novo,
   que já reindexa a coluna `BACKLOG` a partir do topo.
2. **Push 2 — banco:** `prisma/schema.prisma` + `prisma/migrations/**`. Só então
   o `migrate.yml` roda o backfill, com o app novo já no ar.

Se preferir um único push, rode o `migrate.yml` manualmente (**Run workflow**)
depois de confirmar que o deployment da Vercel está ativo.

---

## 5. Rollback

- **Aplicação:** usar o rollback instantâneo da Vercel para o deployment anterior.
- **Banco:** não existe `migrate down` automático. Toda migration precisa de um
  plano explícito de reversão (SQL manual documentado no PR).

---

## 6. Checklist antes do primeiro deploy

- [ ] `DATABASE_URL` e `DIRECT_URL` configuradas na Vercel
- [ ] `AUTH_SECRET` novo, diferente do desenvolvimento
- [ ] Redirect URI do Discord aponta para o domínio de produção
- [ ] `NEXTAUTH_URL` com o domínio de produção
- [ ] Secrets `DATABASE_URL` / `DIRECT_URL` no GitHub para o `migrate.yml`
- [ ] Aplicar a migration `20261104120000_position_invariant` (backfill C1–C5)
- [ ] Rodar `node --env-file=.env scripts/check-game-positions.mjs --strict`
      e confirmar `✅ ok` em todas as colunas
- [ ] Confirmar que o cron de preços tem `CRON_SECRET` configurado

---

## 7. Pendências conhecidas

| Item | Situação |
|---|---|
| C52 — cron de sincronização da biblioteca Steam | Só `update-prices` está agendado em `vercel.json` |
| C41 — cache/rate limit em memória | Em serverless, cada instância tem seu próprio estado |
| C1–C5 — invariante de posição | Lote 1 implementado; migration `20261104120000_position_invariant` pendente de aplicação |
| C39 — índice de coluna | Incluído na migration do Lote 1 |
| C11–C16 — rate limit global e login fail-open | Lote 2, ainda não aplicado |
| Lint — 28 erros pré-existentes | CI roda em modo advisory; corrigir no Lote 0.1 e tornar bloqueante |
