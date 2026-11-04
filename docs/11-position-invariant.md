# 🧩 Invariante de Posição do Kanban — GameNexus

> **Data:** 04/11/2026
> **Escopo:** Lote 1 — C1 a C5 e C39 de `docs/09-problems-audit.md`.
> **Objetivo:** garantir que `position` seja sempre `0..n-1` dentro de
> `(groupId, status)`, sem duplicatas e sem lacunas.

---

## 1. Regra canônica

Para cada coluna `(groupId, status)`:

```
position ∈ { 0, 1, 2, ..., n-1 }   // exatamente uma vez cada
```

A ordem do Kanban é `ORDER BY position ASC, id ASC`. O `id` é apenas
desempate estável — não define ordem de negócio.

`position` é a **única** fonte de verdade da ordem. Sorts alternativos
(nome, nota, preço) mudam apenas a exibição; não reescrevem `position`.

---

## 2. Onde a regra é aplicada

### Servidor

| Operação | Arquivo | Comportamento |
|---|---|---|
| Inserir jogo | `src/app/api/games/route.ts` | Índice `0` da coluna `BACKLOG` (topo de "Quero Jogar"); a coluna é reindexada na mesma transação |
| Mover jogo | `src/app/api/games/[gameId]/move/route.ts` | Reindexa origem e destino na mesma transação |
| Remover jogo | `src/app/api/games/[gameId]/route.ts` | Reindexa a coluna afetada |

Todas as três operações:

1. adquirem `SELECT ... FOR UPDATE` na linha de `Group`;
2. leem a coluna na ordem canônica `(position, id)`;
3. reescrevem as posições via `UPDATE ... FROM (VALUES ...)`.

A inserção é o único caso em que o índice não vem do cliente: o jogo novo entra
em `position = 0` e os demais deslocam para `1..n`. Isso é feito com
`getColumnIds` + `insertAt(ids, newId, 0)` + `applyPositions`, nunca gravando
`position: 0` isolado — o que duplicaria posições (bug C1).

O lock é **por grupo**, não por coluna. Moves são raros e o grupo é a menor
unidade consistente: isso elimina corridas entre inserir, mover e remover sem
introduzir deadlocks entre colunas.

### Cliente

`src/lib/positions.ts` contém as regras puras (`clampPosition`, `insertAt`,
`nextPositionInColumn`, `applyMoveToGames`). O `KanbanBoard` usa exatamente as
mesmas funções para o update otimista, então UI e banco não divergem.

`src/lib/position-repository.ts` contém apenas o que exige banco (lock,
leitura canônica, `applyPositions`). Nunca é importado pelo client.

---

## 3. Semântica de `position` na API

`PATCH /api/games/:gameId/move` recebe `{ status, position, groupId? }`.

- `position` é o **índice de inserção na coluna de destino, já sem o jogo
  movido**. Valores fora do intervalo são limitados (append).
- `groupId` é opcional. Quando enviado, precisa ser igual ao `groupId` do jogo;
  caso contrário a requisição é rejeitada com 400.
- O grupo de autorização é sempre o do jogo, nunca o do body.

Essa semântica é idêntica à de `arrayMove` usada pelo `@dnd-kit`, o que mantém o
resultado otimista igual ao persistido.

---

## 4. Sorts alternativos

Quando `sort !== "position"`:

- arrastar para **outra coluna** muda o status e anexa ao fim da coluna real;
- arrastar **dentro da mesma coluna** é no-op (não há ordem manual a preservar
  enquanto o sort é outro);
- soltar em uma coluna vazia **ou apenas filtrada** também anexa ao fim.

Isso evita o bug em que a posição visual (índice no sort) era gravada como
`position`, embaralhando a ordem padrão.

---

## 5. Migration e backfill

`prisma/migrations/20261104120000_position_invariant/migration.sql`:

1. cria `Game_groupId_status_position_idx` em `(groupId, status, position)`;
2. reindexa **todas** as colunas com:

```sql
ROW_NUMBER() OVER (
  PARTITION BY "groupId", status
  ORDER BY position ASC, "createdAt" ASC, id ASC
) - 1
```

Nas colunas saudáveis o `ORDER BY position` preserva a ordem atual. Nas colunas
corrompidas (todos os jogos em `position = 0`, como o backlog de 99 jogos do
grupo `cmrv7ro5k0002uo5573zkrv5x`), `createdAt` é a única ordem recuperável.

A migration é idempotente: rodar de novo não altera uma coluna já contígua.

> **Ordem de release:** aplique esta migration **depois** que o código novo
> estiver no ar. O app antigo cria jogos com `position = 0`; se a migration
> rodar antes do deploy, um jogo adicionado no intervalo pode ficar duplicado
> em zero. Ver `docs/10-vercel-release.md` §4 (estratégia de dois pushes).

### Reversão

Não existe rollback automático. A migration só altera a coluna `position` e
cria um índice. Reverter significa remover o índice e aceitar a ordem anterior
(que, em colunas corrompidas, era indefinida).

---

## 6. Como verificar

```bash
# Somente leitura
node --env-file=.env.local scripts/check-game-positions.mjs

# Falha (exit 1) se qualquer coluna estiver inconsistente
node --env-file=.env.local scripts/check-game-positions.mjs --strict
```

Critério de aceite após aplicar a migration:

1. todas as colunas com `min=0`, `max=n-1`, `distinct=n`;
2. adicionar 3 jogos → posições `0, 1, 2`, com o mais recente em `0`;
3. mover topo → meio → fim → outra coluna;
4. remover um jogo do meio → sem lacunas;
5. recarregar a página → ordem inalterada.

---

## 7. Trade-offs conhecidos

| Decisão | Motivo | Custo |
|---|---|---|
| Reindexar a coluna inteira | Correção e simplicidade; elimina lacunas/duplicatas por construção | `O(n)` updates por move; irrelevante para centenas de jogos |
| Lock na linha de `Group` | Serializa todas as operações de posição do grupo | Moves do mesmo grupo não são concorrentes (aceitável) |
| `position` inteiro | Compatível com os dados atuais e com a API existente | Reordenação concorrente exige reindexação (feita sob lock) |
| `groupId` opcional no body | Mantém compatibilidade com o cliente atual | Precisa validar contra o jogo (feito) |

Se o backlog pessoal/público chegar a milhares de itens por coluna, a evolução
natural é ordenação fracionária (LexoRank/float) ou tabela de ordenação
separada. Não vale a pena antecipar isso agora.

---

## 8. Fora de escopo (permanece no Lote 2+)

- Rate limit global e login fail-open (`C11–C16`).
- Cron da biblioteca Steam (`C52`).
- Dívida de lint (`no-explicit-any`) — CI em modo advisory até o Lote 0.1.
- Refatoração de `auth()` nas libs (`C23`) e unificação do parser Steam
  (`C28–C31`).
