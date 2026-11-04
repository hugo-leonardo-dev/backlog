# 🐞 Auditoria de Problemas — GameNexus

> **Data:** 04/11/2026
> **Commit analisado:** `7cadab3 fix: deploy`
> **Escopo:** análise estática de arquitetura, código, banco, deploy e testes.
> **Modo:** somente leitura. Nenhum arquivo foi alterado, nenhuma migration foi executada, nenhuma dependência foi instalada.
> **Objetivo:** catalogar os problemas encontrados, com evidência, impacto e correção recomendada.

> **Atualização (04/11/2026):** o Lote 0 foi aplicado — C48, C49, C50, C51 e C55
> estão corrigidos. Ver `docs/10-vercel-release.md`.
>
> **Atualização (04/11/2026):** o Lote 1 foi implementado — C1, C2, C3, C4, C5 e
> C39. O código e a migration estão prontos; a migration ainda **não foi aplicada
> em produção**. Ver `docs/11-position-invariant.md`. Os demais itens permanecem
> pendentes.

---

## Legenda

| Símbolo | Significado |
|---|---|
| ✅ **Fato** | Confirmado por leitura do código/configuração, com referência de arquivo e linha |
| 🟡 **Hipótese** | Inferência plausível; exige execução, medição ou teste manual para confirmar |
| 🔴 **Crítica** | Impede deploy ou corrompe a feature principal; corrigir antes de qualquer feature nova |
| 🟠 **Alta** | Risco real de segurança, indisponibilidade ou dados incorretos |
| 🟡 **Média** | Dívida estrutural ou bug de escopo limitado |
| 🔵 **Baixa** | Higiene, consistência e melhorias incrementais |

**Observação:** os comandos de build/lint/teste **não foram executados** nesta auditoria. As conclusões de deploy são baseadas na configuração presente no repositório.

---

## Resumo

| Categoria | Críticas | Altas | Médias | Baixas | Total |
|---|---:|---:|---:|---:|---:|
| Deploy e CI | 3 | 2 | 3 | 1 | 9 |
| Correção de dados | 1 | 3 | 3 | 3 | 10 |
| Segurança e autorização | 2 | 4 | 3 | 3 | 12 |
| Arquitetura e duplicação | 0 | 1 | 9 | 3 | 13 |
| Performance, banco e cache | 0 | 1 | 8 | 3 | 12 |
| Frontend, mobile e a11y | 0 | 0 | 2 | 3 | 5 |
| Testes e documentação | 0 | 1 | 1 | 0 | 2 |
| **Total** | **6** | **12** | **29** | **16** | **63** |

> A contagem inclui itens latentes e hipóteses. Nem todo item é um bug em produção hoje; a severidade considera o pior cenário plausível.

---

## 1. Deploy e CI

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C48 | 🔴 | ✅ Fato | `package.json:8` | `build` executa `prisma migrate deploy && next build` | Build passa a exigir banco e credencial de migration; CI/build de imagem pode falhar ou migrar sem intenção |
| C49 | 🔴 | ✅ Fato | `prisma.config.ts:10`; `Dockerfile:51,100-118`; `docker-compose.yml:68-71,199-201`; `.dockerignore` | CLI exige `DIRECT_URL`, mas o builder e o serviço `migrate` fornecem apenas `DATABASE_URL`; `.env` é excluído da imagem | `docker compose build` e `docker compose run --rm migrate` falham por ausência de `DIRECT_URL` |
| C50 | 🔴 | ✅ Fato | `.github/workflows/deploy.yml:229-244` | `- name: Post-deploy verification` está na indentação do mapping `jobs:`, não do job `deploy` | YAML inválido; o workflow não carrega |
| C51 | 🟠 | ✅ Fato | `.github/workflows/deploy.yml:47,129-132` | Trigger em `production`, mas o script faz `git checkout main` / `git pull origin main` | Push em `production` pode deployar outro commit (ou nenhum) |
| C52 | 🟡 | ✅ Fato | `vercel.json:1-8`; `src/app/api/cron/steam-library-sync/route.ts` | Só o cron de preços está agendado; o sync de biblioteca não tem agendamento no modelo Vercel | Bibliotecas Steam nunca são re-sincronizadas automaticamente no Vercel |
| C53 | 🟡 | ✅ Fato | `src/lib/logger.ts:49-55` | Logger omite stack trace em produção | Contraria AGENTS §8 e dificulta debug em produção |
| C54 | 🟡 | ✅ Fato | `src/lib/api-utils.ts:155-192`; rotas sem `userId` | `handleApiError` não registra `groupId`, payload ou requestId; várias rotas não passam `userId` | Logs não permitem reconstruir o incidente |
| C55 | 🟡 | ✅ Fato | `.github/workflows/` | Não existe workflow de `lint`, `typecheck`, `test` ou `build` | Regressões só aparecem em produção |
| C56 | 🔵 | ✅ Fato | `STATUS.md`, `README.md`, `todos.md`, `docs/README.md` | Documentação diverge do código (colunas, Vercel vs Oracle, features já implementadas, doc 08 fora do índice) | Onboarding e decisões ficam não confiáveis |

### Detalhe C48–C49 — bloqueio de deploy

**Fato:** `prisma.config.ts` resolve a URL do CLI via `env("DIRECT_URL")`. O `Dockerfile` do estágio `builder` roda `npm run build` (linha 51), que por sua vez roda `prisma migrate deploy`. O `.dockerignore` exclui `.env`, e o `docker-compose.yml` não passa `build.args` nem `environment` para o build. O serviço `migrate` recebe apenas `DATABASE_URL` (linhas 199-201).

**Consequência:** o build da imagem e/ou o container de migration falham antes de a aplicação subir.

**Correção recomendada:**
1. Remover `prisma migrate deploy` de `build`.
2. Migrar apenas no serviço `migrate` ou em um passo explícito de release.
3. Fornecer `DIRECT_URL` ao serviço `migrate` (ou aceitar fallback documentado para `DATABASE_URL` no `prisma.config.ts`).
4. No Vercel, configurar `DIRECT_URL` no ambiente de build/release, se esse modelo for mantido.

### Detalhe C50–C51 — workflow

**Fato:** a linha 232 começa com `  - name:`, no mesmo nível de `deploy:` dentro de `jobs:`. Isso é estruturalmente inválido em YAML para GitHub Actions. Além disso, o trigger é `production` (linha 47), mas o deploy faz checkout de `main` (linhas 129-132).

**Correção recomendada:** transformar a verificação pós-deploy em um step do job `deploy` (ou em um job separado com checkout/setup SSH) e alinhar o trigger com a branch efetivamente deployada.

---

## 2. Correção de dados (Kanban)

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C1 | 🔴 | ✅ Fato | `src/app/api/games/route.ts:65-89` (linha 78) | Todo jogo novo é criado com `position: 0` | Posições duplicadas; ordenação padrão instável; reorder e delete incorretos |
| C2 | 🟠 | ✅ Fato | `src/components/game/KanbanBoard.tsx:274-278`; `src/app/group/[groupId]/page.tsx:28-42,68` | O destino do drop usa `overGame.position`, mas a lista pode estar ordenada por nome/nota/preço no servidor | Soltar em uma posição visual grava outra posição lógica |
| C3 | 🟠 | ✅ Fato | `KanbanBoard.tsx:288-294,336-342` | O update otimista move apenas o card arrastado; os irmãos não são deslocados | A UI mostra ordem diferente do banco até `router.refresh()` |
| C4 | 🟠 | ✅ Fato | `KanbanBoard.tsx:327-330` | “Mover via menu” usa `targetPosition = length` da coluna | Com posições duplicadas/lacunas, o destino não é o fim real |
| C5 | 🟡 | ✅ Fato | `src/app/api/games/[gameId]/route.ts:28-40` | Delete decrementa apenas `position > game.position` | Com duplicatas em `0`, os jogos restantes não são reindexados |
| C6 | 🟡 | ✅ Fato | `KanbanBoard.tsx:529-555` | Com filtro ativo, colunas vazias não renderizam drop zone | Não é possível arrastar para uma coluna vazia durante busca/filtro |
| C7 | 🟡 | 🟡 Hipótese | `KanbanBoard.tsx:257-357`; `src/hooks/useMoveGame.ts:30-48` | Movimentos rápidos no mesmo card podem aplicar rollback sobre estado já alterado | Ordem visual pode “voltar” incorretamente |
| C8 | 🔵 | ✅ Fato | `src/app/group/[groupId]/page.tsx:28-42` | `getGameOrderBy` retorna `Record<string, unknown>` e faz fallback silencioso para sort inválido | Perda de type safety; parâmetro inválido não é rejeitado |
| C9 | 🔵 | ✅ Fato (latente) | `src/lib/groups.ts:136-148` | Checagem de “último OWNER” e delete não estão na mesma transação | Corrida pode remover dois owners se transferência de posse for adicionada |
| C10 | 🔵 | 🟡 Hipótese | `src/lib/groups.ts:27-39` | Convite é gerado com check-then-create sem retry em P2002 | Colisão rara retorna conflito genérico |

### Detalhe C1–C5 — a invariante de posição não existe

O sistema tem duas fontes de ordem: a ordem visual do client e `(status, position)` no banco. Não há garantia de que `position` seja única, contígua ou compatível com a ordenação solicitada.

Fluxo problemático:

1. `POST /api/games` cria com `position: 0`.
2. Vários jogos passam a compartilhar `0`.
3. `orderBy: { position: "asc" }` não define desempate → ordem imprevisível.
4. O move calcula destino a partir da posição do card “over”, que pode não corresponder ao índice visual.
5. O update otimista move só um card; os demais não deslocam.
6. O delete decrementa somente posições maiores que a removida; duplicatas ficam intactas.

**Correção recomendada:**

- `position` é a única fonte de verdade.
- Inserção: `max(position)+1` dentro de transação.
- Leitura: `orderBy: [{ position: "asc" }, { id: "asc" }]`.
- Move: reindexar origem e destino na mesma transação.
- Delete: reindexar a coluna afetada.
- Com sort ≠ `position`, arrastar apenas troca de coluna e insere no fim (ou desabilita reordenação manual).
- Client: deslocar irmãos no update otimista nas duas colunas.

**Critério de aceite:** criar 3 jogos → posições `0,1,2`; mover para topo/fim/outra coluna mantém posições únicas e contíguas; deletar preserva a ordem; refresh não altera a ordem exibida.

---

## 3. Segurança e autorização

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C11 | 🔴 | ✅ Fato | `src/app/api/games/search/route.ts:11-26` | `GET /api/games/search` não exige autenticação | Qualquer cliente anônimo consome a cota global da Steam |
| C12 | 🔴 | ✅ Fato | `src/lib/rate-limit.ts:73-75`; `src/lib/steam.ts:124,224`; `games/route.ts:53` | Rate limit da Steam é uma única chave global (`ratelimit:steam-api`) | Um usuário/anon bloqueia todos; sem isolamento por usuário/IP |
| C13 | 🟠 | ✅ Fato | `src/app/api/games/route.ts:53` + `src/lib/steam.ts:224` | O POST de jogo consome o rate limit duas vezes | Capacidade efetiva cai pela metade (~10 → ~5 adições/min) |
| C14 | 🟠 | ✅ Fato | `src/lib/rate-limit.ts:73-75`; `api/steam/link/route.ts:35`; `api/steam/link/callback:32`; `api/auth/steam:24`; `api/auth/steam/callback:42` | Rate limit de auth também é global | Um atacante pode bloquear login/vinculação de todos |
| C15 | 🟠 | ✅ Fato | `src/lib/auth.ts:118-122` | Falha ao persistir usuário Discord é engolida e `signIn` retorna `true` | Sessão pode existir sem `session.user.id`; APIs passam a responder 401 |
| C16 | 🟠 | ✅ Fato derivado | `src/lib/auth.ts:77-87`; `prisma/schema.prisma:15` | Upsert Discord usa apenas `discordId`; `User.email` é único | Usuário cadastrado por e-mail que entra por Discord com o mesmo e-mail cai em P2002 engolido → login quebrado |
| C17 | 🟡 | ✅ Fato | `src/app/api/auth/register/route.ts:6-58` | `POST /api/auth/register` não tem rate limit | Custo de `bcrypt(12)` pode ser abusado para DoS |
| C18 | 🟡 | ✅ Fato | `groups/[groupId]/route.ts:147-164`; `members/[memberId]/route.ts:23-31`; `groups/join/route.ts:21-26`; `games/route.ts:92-98`; `games/search/route.ts:27-30` | Rotas traduzem erros comparando `error.message` | Renomear um código quebra o HTTP status silenciosamente |
| C19 | 🟡 | ✅ Fato | `src/lib/api-utils.ts:105-112,132-151` | `AuthError` com mensagem fora de `USER_MESSAGES` pode vazar código interno | Ex.: `GROUP_HAS_MEMBERS` se uma rota esquecer o caso especial |
| C20 | 🔵 | ✅ Fato | `src/app/api/games/[gameId]/move/route.ts:16-20,45-47` | Move aceita `groupId` do corpo, embora o jogo já tenha grupo | Não é explorável hoje, mas o contrato é redundante e frágil |
| C21 | 🔵 | ✅ Fato | `src/app/api/cron/*/route.ts` | Comparação de `CRON_SECRET` não é timing-safe | Risco prático baixo; higiene |
| C22 | 🔵 | ✅ Fato | `src/app/api/user/route.ts:33-41` | `PATCH /api/user` aceita qualquer string em `avatarUrl` | Sem allowlist de host/esquema; lixo e tracking externo |

### Detalhe C11–C14 — cota global como vetor de indisponibilidade

**Fato:** `getRateLimitKey("steam-api")` retorna uma chave fixa. O endpoint de busca é público e chama `searchSteamGames`, que consome essa chave. O POST de jogo consome a mesma chave duas vezes.

**Cenário:** um cliente anônimo envia 10 buscas por minuto e mantém a cota esgotada. Nenhum usuário autenticado consegue buscar ou adicionar jogos. O mesmo vale para `ratelimit:auth`, que bloqueia login/vinculação globalmente.

**Correção recomendada:**
1. Exigir autenticação em `/api/games/search`.
2. Chave por ator: `ratelimit:steam:${userId}` (ou IP confiável para rotas públicas).
3. Uma checagem por operação de negócio (não no route **e** na lib).
4. Limites separados por tipo: busca, detalhes, biblioteca, auth.

### Detalhe C15–C16 — login falha aberto

**Fato:** o `catch` do upsert Discord apenas loga e retorna `true`. Na primeira autenticação, o callback `jwt` tenta `findUnique` por `discordId`; se não encontrar, não define `token.id`. O `session` callback só preenche `session.user.id` se `token.id` existir. Resultado: sessão criada, mas APIs autenticadas falham.

**Agravante:** como `User.email` é único e o upsert procura apenas por `discordId`, um usuário que já tem conta por e-mail e entra por Discord com o mesmo e-mail provoca violação de unique. O erro é engolido e o login fica quebrado.

**Correção recomendada:**
- Falhar fechado: se a persistência falhar, `signIn` deve retornar `false` (ou redirecionar com erro claro).
- Definir a política de vínculo por e-mail: vincular automaticamente, criar conta separada ou rejeitar com mensagem.
- Testar o cenário “conta credentials existente + login Discord com mesmo e-mail”.

---

## 4. Arquitetura e duplicação

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C23 | 🟠 | ✅ Fato | `src/lib/groups.ts:22,73,103,157,214` | Libs de domínio chamam `auth()` internamente | Domínio impossível de reusar em cron/CLI/teste; sessão resolvida duas vezes |
| C24 | 🟡 | ✅ Fato | `src/app/dashboard/page.tsx:30,36`; `src/lib/groups.ts:73` | Dashboard chama `auth()` e depois `listUserGroups()`, que chama `auth()` de novo | Duas resoluções de sessão por render |
| C25 | 🟡 | ✅ Fato | `src/lib/use-game-refresh.ts:41-64`; `KanbanBoard.tsx:20,155-156` | `useGameRefresh.moveGame` é código morto e duplica `useMoveGame` | Duas implementações de move; a usada é outra |
| C26 | 🟡 | ✅ Fato | `src/components/group/GameSearchInput.tsx:86-125,128-159` | Dois fluxos de adicionar jogo quase idênticos | Divergência de tratamento de erro/estado |
| C27 | 🟡 | ✅ Fato | `GameSearchInput.tsx:115,151` | `data.game.title` é acessado sem guarda após `!res.ok` | Quebra em runtime se o contrato de erro mudar |
| C28 | 🟡 | ✅ Fato | `src/lib/steam.ts:215-303`; `src/lib/steam-prices.ts:17-40` | Parsing de `appdetails` duplicado entre busca e cron | Regras de preço/data divergem com o tempo |
| C29 | 🟡 | ✅ Fato | `steam.ts:133-134,168-169,200-201`; `steam-prices.ts:53-54` | User-Agent e timeout inconsistentes; `appdetails` em `fetchSteamGameData` não tem timeout | Comportamento imprevisível em falha da Steam |
| C30 | 🟡 | ✅ Fato | `steam-prices.ts:186-188,209-211`; comentários `69-73,119-134,175-178` | Dois delays de 500 ms por lote e comentários contraditórios | Latência dobrada; documentação enganosa |
| C31 | 🟡 | ✅ Fato | `steam-prices.ts:96-100,198` | `persistPrice` busca jogadores sequencialmente por jogo | +N requisições seriais; cron mais lento |
| C32 | 🟡 | ✅ Fato | `src/lib/api-utils.ts:81-92`; `groups/[groupId]/route.ts:70-81`; `groups.ts:108-120,162-174` | Autorização de owner duplicada em três lugares; `requireOwner` está morto | Divergência de mensagem/status e mais superfície para bug |
| C33 | 🔵 | ✅ Fato | `src/lib/api-utils.ts:41-49` | `apiError` aceita código **ou** status numérico | Duas convenções na mesma função |
| C34 | 🔵 | ✅ Fato | `src/lib/types.ts:23,50` | `MemberData.role` é `string`, embora exista `MemberRole` | Perda de type safety |
| C35 | 🔵 | ✅ Fato | `src/lib/use-game-refresh.ts` | Hook em `src/lib` | Camada inconsistente (`lib` deveria ser isomórfico) |

### Detalhe C23 — o acoplamento mais custoso

Enquanto `createGroup()` decide “quem é o usuário”, ela não pode ser chamada por um cron, por um teste de integração ou por uma futura API pública. O padrão correto:

```
Route → requireActor() → actorId
Service(actorId, input) → authorization(actorId, scope) → repository
```

Serviços não importam `auth()`, `next/headers` nem `NextResponse`.

### Detalhe C25 — código morto que confunde

`KanbanBoard` importa `useGameRefresh` apenas para obter `isRefreshing` (linha 155) e usa `useMoveGame` para mover (linha 156). O `moveGame` de `useGameRefresh` (linhas 41-64) nunca é chamado. Remover evita que alguém “conserte” a implementação errada.

---

## 5. Performance, banco e cache

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C36 | 🟠 | ✅ Fato | `src/lib/steam-library.ts:181-198`; `group/[groupId]/page.tsx:101-103,160-162` | `getUserLibraryMeta` carrega **todos** os `steamAppId` do usuário a cada render de grupo | Biblioteca de milhares de jogos vira payload e array no client |
| C37 | 🟡 | ✅ Fato | `group/[groupId]/page.tsx:56-79` | Página carrega todos os membros, todos os jogos e `addedBy` sem paginação | Render e payload crescem linearmente com o grupo |
| C38 | 🟡 | ✅ Fato | `steam-prices.ts:145-156` | Cron carrega todos os appIds distintos e fatia em memória; `skip` é instável | Custo crescente; paginação pode pular/duplicar jogos |
| C39 | 🟡 | ✅ Fato | `prisma/schema.prisma:114` | Sem índice composto `[groupId, status, position]` | `updateMany` de reorder faz scan dos jogos do grupo |
| C40 | 🟡 | ✅ Fato | `prisma/schema.prisma:55-57` | `@@index([userId])` em `SteamOwnedGame` é redundante com o prefixo do unique | Índice extra sem benefício |
| C41 | 🟡 | ✅ Fato | `src/lib/cache.ts:5-6`; `src/lib/rate-limit.ts:5-6`; `docker-compose.yml:100-101,160-188` | Cache e rate limit são memória de processo; Redis existe no Compose mas não é lido | Multi-instância/serverless quebra cota e cache |
| C42 | 🟡 | ✅ Fato | `src/lib/cache.ts:16-23`; `src/lib/rate-limit.ts:16-25` | `setInterval` de limpeza não é `unref()` nem cancelado | Mantém processo vivo em testes/scripts; hot reload acumula timers |
| C43 | 🟡 | ✅ Fato | `src/lib/prisma.ts:20-32` | Loga host/SSL no boot, fixa `max: 5` e decide SSL por `includes("supabase")` | Vazamento de infra em log; pool inadequado para serverless; heurística frágil |
| C44 | 🟡 | ✅ Fato | `src/lib/prisma.ts:10-18` | Lança no import se `DATABASE_URL` faltar | Build/coleta de páginas falha antes de qualquer tratamento |
| C45 | 🔵 | ✅ Fato | `src/hooks/useSteamSearch.ts:69-83` | Cache de busca do client nunca é evicted | Crescimento limitado por sessão, mas sem limite |
| C46 | 🔵 | ✅ Fato | `next.config.ts:13-14`; `GameCard.tsx:117`; `GameSearchInput.tsx:317` | `next/image` com `unoptimized: true`; outros lugares usam `<img>` | Inconsistência sem ganho real de otimização |
| C47 | 🔵 | ✅ Fato | `group/[groupId]/page.tsx:17-26,56-79` | `generateMetadata` faz query extra do grupo | Uma query redundante por navegação |

### Detalhe C36 — biblioteca inteira no Kanban

O client só precisa saber se **os jogos do grupo** são possuídos. Enviar a biblioteca inteira é desnecessário e cresce sem limite. Consulta recomendada:

```ts
const groupAppIds = group.games.map((g) => g.steamAppId);

const owned = await prisma.steamOwnedGame.findMany({
  where: { userId, steamAppId: { in: groupAppIds } },
  select: { steamAppId: true },
});
```

Alternativa: incluir `owned` por jogo via join e remover o `Set` do client.

### Detalhe C41–C42 — cache/rate limit com ciclo de vida frágil

O `setInterval` no módulo não é `unref()` e não tem cleanup. Em testes e scripts, mantém o processo vivo; em hot reload, acumula timers. Redis está provisionado no Compose (`REDIS_URL`), mas nunca é lido pelo código — a única menção é um comentário em `steam-auth.ts:243`.

**Correção recomendada:** portas `CacheStore` e `RateLimiter`, com implementação em memória como default e adapter Redis quando houver mais de uma instância. Usar `timer.unref()` e cleanup explícito.

---

## 6. Frontend, mobile e acessibilidade

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C57 | 🟡 | 🟡 Hipótese | `KanbanBoard.tsx:81-115` | Auto-scroll calcula borda a partir do elemento no centro da tela | Pode rolar sem intenção quando o elemento central é alto; exige QA em mobile |
| C58 | 🟡 | ✅ Fato | `GameSearchInput.tsx:250-254,297-350` | `role="listbox"`/`option` sem `aria-activedescendant` nem ids | Leitor de tela não anuncia a opção ativa |
| C59 | 🔵 | ✅ Fato | `KanbanBoard.tsx:238-242` | Sensor escolhido por `window` durante render | Funciona, mas troca de sensor após hidratação; frágil |
| C60 | 🔵 | ✅ Fato | `GameSearchInput.tsx:299-308` | Adicionar jogo permite múltiplos cliques em cards diferentes | Requisições concorrentes; 409 cobre, mas UX é confusa |
| C61 | 🔵 | ✅ Fato | `GameCard.tsx:169-216` | Ações dependem de hover no desktop | Em telas híbridas, descoberta ruim |

O Kanban tem boa intenção de touch (`TouchSensor` com long press, vibração) e o comentário em `KanbanBoard.tsx:218-225` explica por que `PointerSensor` não é usado junto. **Preservar esse comportamento** na refatoração.

---

## 7. Testes e documentação

| ID | Sev. | Tipo | Local | Problema | Impacto |
|---|---|---|---|---|---|
| C62 | 🟠 | ✅ Fato | `src/lib/__tests__/` | Apenas 5 suítes unitárias (Steam/perfil); nada de grupos, jogos, move, autorização, APIs ou UI | Bugs C1–C5 não têm rede de proteção |
| C63 | 🟡 | ✅ Fato | `STATUS.md`, `README.md`, `todos.md` | Documentação defasada e contraditória | Decisões e onboarding ficam não confiáveis |

> O CI ausente está catalogado como **C55** na seção 1 (Deploy e CI) para não duplicar o mesmo problema em duas contagens.

### C62 — cobertura existente

```
src/lib/__tests__/steam-auth.test.ts
src/lib/__tests__/steam-library.test.ts
src/lib/__tests__/steam-link.test.ts
src/lib/__tests__/steam-profile.test.ts
src/lib/__tests__/steam-user.test.ts
```

Não há testes para:

- `POST /api/games`, `DELETE /api/games/[id]`, `PATCH /api/games/[id]/move`
- `POST/GET /api/groups`, `join`, `PATCH/DELETE /api/groups/[id]`, `members`
- Matriz 200/201/400/401/403/404/409/422/429/500 exigida pelo AGENTS §9
- Componentes `KanbanBoard`, `GameSearchInput`, `GameCard`
- Fluxo e2e (login → grupo → adicionar → mover → remover)

---

## 8. O que **não** é problema

Para evitar correções desnecessárias:

- **Não é necessário reescrever o projeto**, trocar Next.js, adotar microserviços, tRPC, Redux/Zustand ou monorepo.
- **Não é necessário trocar Prisma ou o adapter `pg`.**
- **O parser Steam OpenID é sólido**: state em cookie HttpOnly de uso único, validação de `return_to`, `check_authentication`, anti-replay e constraint única (`src/app/api/steam/link/callback/route.ts:41-99`, `src/lib/steam-auth.ts`).
- **Unique constraints existentes são boas**: `[groupId, steamAppId]` e `User.steamId`.
- **O sync da biblioteca é idempotente por transação** (`deleteMany + createMany + update` em `steam-library.ts:151-165`).
- **O healthcheck é real**, com query no banco (`api/health/route.ts:34-58`).
- **Não há SQL injection ou XSS evidente**; React escapa texto e não há `dangerouslySetInnerHTML`.
- **O TouchSensor com long press está correto** e deve ser mantido.

---

## 9. Ordem recomendada de correção

| Ordem | Itens | Motivo |
|---|---|---|
| 1 | C48, C49, C50, C51 | Sem deploy confiável, nada mais chega em produção |
| 2 | C1–C5 | Corrompe a feature principal (Kanban) |
| 3 | C11–C16 | Indisponibilidade global e login quebrado |
| 4 | C23, C24, C32, C18, C19 | Base estrutural para o resto |
| 5 | C25–C31 | Unificação de move, add e Steam |
| 6 | C36–C42 | Performance, payload, cache e índices |
| 7 | C55, C62, C63 | Rede de proteção e documentação |
| 8 | C6–C10, C17, C20–C22, C33–C35, C43–C47, C52–C54, C57–C61 | Higiene, mobile, a11y e operação |

---

## 10. Como validar (quando autorizado)

```bash
npm run lint
npx tsc --noEmit
npx prisma validate
npx prisma generate
npm run test
npm run build
docker compose build
docker compose run --rm migrate
```

Testes manuais mínimos:

1. Criar grupo → adicionar 3 jogos → conferir posições `0,1,2` no banco.
2. Mover para topo, meio, fim e outra coluna → refresh → ordem estável.
3. Deletar jogo do meio → ordem preservada.
4. Buscar jogo sem login → deve receber 401.
5. Exceder o limite com um usuário → outro usuário não deve ser afetado.
6. Login por e-mail e depois por Discord com o mesmo e-mail → comportamento definido e testado.
7. Mobile: long press, scroll vertical, scroll horizontal, drop em coluna vazia com filtro ativo.

---

*Documento gerado a partir da auditoria estática de 04/11/2026. Nenhum código foi modificado.*
